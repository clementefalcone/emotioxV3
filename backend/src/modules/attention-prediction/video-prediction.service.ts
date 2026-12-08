/**
 * Video Attention Prediction Service
 * Processes video frames sequentially through TranSalNet, accumulates saliency,
 * runs hybrid saliency on the accumulated map, and computes temporal grid attention.
 *
 * Memory-efficient: keeps a single running sum (~442KB) + 1 active frame.
 * Peak memory: ~1.3MB regardless of frame count.
 */

import {
    predictAttentionFast,
    computeAutoPresets,
    computeGriddedAOIs,
    extractHeatmapPoints,
    suppressWhitespaceSaliency,
} from './attention-prediction.service';
import { type AnalysisProfile } from './ai-analysis.service';
import { getMediaPath, getMediaUrl } from '../../config/local-storage';
import type { VideoJobEvent } from './video-prediction-jobs';
import { ATTENTION_GRID_SIZE, ATTENTION_GRID_VERSION, type AttentionGrid } from './attention-grid';
import { predictWithTased, renderVideo as renderVideoClient, type TasedResult, type RenderVideoResult, type RenderVideoInput } from './tased-client';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

// ─── Types ───────────────────────────────────────────────────────────

export interface VideoFrameInput {
    mediaId: string;
    timestamp: number; // seconds
    s3Key: string;
}

export interface VideoFrameResult {
    mediaId: string;
    timestamp: number;
    heatmapData: Array<{ x: number; y: number; value: number }>;
}

export interface TemporalGridCell {
    label: string;
    row: number;
    col: number;
    timeSeries: number[]; // attention value per frame
}

export interface VideoPredictionResult {
    accumulatedHeatmapData: Array<{ x: number; y: number; value: number }>;
    autoPresets: { blur: number; opacity: number; threshold: number; concentration: number; coverage: number };
    griddedAOIs: Array<{ label: string; x: number; y: number; width: number; height: number; attention: number; rank: number }>;
    frames: VideoFrameResult[];
    temporalGrid: TemporalGridCell[];
    aoiAttention?: Record<string, { totalAttention: number; frameCount: number }>;
    thermalMap?: string;       // base64-encoded Uint8Array (dense saliency, 0-255)
    thermalMapWidth?: number;  // pixel width of thermal map
    thermalMapHeight?: number; // pixel height of thermal map
    totalFrames: number;
    failedFrames: number;
    processingTimeMs: number;
}

export interface AoiTimeRange {
    aoiId: string;
    startTime: number; // seconds
    endTime: number;   // seconds
}

export interface VideoGridConfig {
    cols: number; // 2-5
    rows: number; // 2-5
}

export type ProgressCallback = (event: VideoJobEvent) => void;

// ─── Constants ───────────────────────────────────────────────────────

const MAX_FRAMES = 120;
const DEFAULT_GRID_COLS = 4;
const DEFAULT_GRID_ROWS = 4;
const FRAME_TIMEOUT_MS = 60_000; // 60s per frame — abort if ONNX hangs

/** Wraps a promise with a timeout. Rejects if not resolved within ms. */
function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`Timeout: ${label} exceeded ${ms}ms`)), ms);
        promise.then(
            (v) => { clearTimeout(timer); resolve(v); },
            (e) => { clearTimeout(timer); reject(e); },
        );
    });
}

// ─── Helpers ─────────────────────────────────────────────────────────

/**
 * Resolves peak extraction options from API threshold (legacy 0-1 float).
 * @param threshold - Minimum saliency on normalized map
 * @param maxPoints - Cap on exported hotspots
 * @returns Options for extractHeatmapPoints
 */
function buildExtractOptions(
    threshold: number,
    maxPoints: number,
    forAccumulated = false,
): { minAbsolute: number; maxPoints: number; gridCols: number; minRelative: number } {
    // Accumulated video maps are smoother (averaged across frames) — use relaxed thresholds
    if (forAccumulated) {
        return {
            minAbsolute: Math.max(0.15, threshold * 0.5),
            maxPoints,
            gridCols: 48,
            minRelative: 0.25,
        };
    }
    return {
        minAbsolute: Math.max(0.4, threshold),
        maxPoints,
        gridCols: maxPoints > 60 ? 28 : 24,
        minRelative: 0.58,
    };
}

/**
 * Compute average saliency for a single grid cell from a saliency map.
 */
export function computeCellAverage(
    map: Float32Array,
    w: number,
    h: number,
    gridRow: number,
    gridCol: number,
    gridCols: number,
    gridRows: number,
): number {
    const cellW = Math.floor(w / gridCols);
    const cellH = Math.floor(h / gridRows);
    const startCol = gridCol * cellW;
    const startRow = gridRow * cellH;
    const endCol = Math.min(startCol + cellW, w);
    const endRow = Math.min(startRow + cellH, h);

    let sum = 0;
    let count = 0;
    for (let r = startRow; r < endRow; r++) {
        for (let c = startCol; c < endCol; c++) {
            sum += map[r * w + c];
            count++;
        }
    }
    return count > 0 ? sum / count : 0;
}

// ─── Main Pipeline ───────────────────────────────────────────────────

export async function predictVideoFrames(
    frames: VideoFrameInput[],
    threshold: number,
    profile?: AnalysisProfile,
    onProgress?: ProgressCallback,
    gridConfig?: VideoGridConfig,
    aoiTimeRanges?: AoiTimeRange[],
): Promise<VideoPredictionResult> {
    if (frames.length > MAX_FRAMES) {
        throw new Error(`Too many frames: ${frames.length} (max ${MAX_FRAMES})`);
    }
    if (frames.length === 0) {
        throw new Error('No frames provided');
    }

    const gridCols = Math.max(2, Math.min(5, gridConfig?.cols ?? DEFAULT_GRID_COLS));
    const gridRows = Math.max(2, Math.min(5, gridConfig?.rows ?? DEFAULT_GRID_ROWS));

    const startTime = Date.now();
    const totalFrames = frames.length;

    // Running accumulator (memory-efficient: ~442KB fixed)
    let runningSum: Float32Array | null = null;
    let mapWidth = 0;
    let mapHeight = 0;
    let successCount = 0;
    let failedFrames = 0;

    // Per-frame results
    const frameResults: VideoFrameResult[] = [];

    // Temporal grid: gridCols*gridRows cells, each with a time series
    const gridAttention: number[][] = Array.from(
        { length: gridCols * gridRows },
        () => [],
    );

    // Representative frame path for hybrid saliency (middle frame)
    const middleIdx = Math.floor(frames.length / 2);
    let representativeFramePath = '';

    // ─── Phase 1: Sequential frame prediction ────────────────────────

    for (let i = 0; i < frames.length; i++) {
        const frame = frames[i];
        const imagePath = getMediaPath(frame.s3Key);

        try {
            console.error(`[VideoPrediction] Frame ${i}/${frames.length} starting (${frame.mediaId})`);
            const { map, width, height } = await withTimeout(
                predictAttentionFast(imagePath),
                FRAME_TIMEOUT_MS,
                `Frame ${i} (${frame.mediaId})`,
            );

            // Initialize accumulator on first success
            if (!runningSum) {
                mapWidth = width;
                mapHeight = height;
                runningSum = new Float32Array(width * height);
            }

            // Accumulate running sum
            for (let j = 0; j < map.length; j++) {
                runningSum[j] += map[j];
            }

            // Extract per-frame heatmap points (coarser step)
            const heatmapData = extractHeatmapPoints(
                map,
                width,
                height,
                buildExtractOptions(threshold, 48),
            );
            frameResults.push({
                mediaId: frame.mediaId,
                timestamp: frame.timestamp,
                heatmapData,
            });

            // Compute per-cell attention for temporal grid
            for (let gr = 0; gr < gridRows; gr++) {
                for (let gc = 0; gc < gridCols; gc++) {
                    const cellIdx = gr * gridCols + gc;
                    gridAttention[cellIdx].push(
                        computeCellAverage(map, width, height, gr, gc, gridCols, gridRows),
                    );
                }
            }

            // Track representative frame
            if (i === middleIdx) {
                representativeFramePath = imagePath;
            }

            successCount++;

            onProgress?.({
                type: 'frame-complete',
                frameIndex: i,
                totalFrames,
                mediaId: frame.mediaId,
                timestamp: frame.timestamp,
            });
        } catch (err) {
            failedFrames++;
            console.error(`[VideoPrediction] Frame ${i} failed (${frame.mediaId}):`, err);

            // Push zeros for temporal grid continuity
            for (let cellIdx = 0; cellIdx < gridCols * gridRows; cellIdx++) {
                gridAttention[cellIdx].push(0);
            }

            onProgress?.({
                type: 'frame-error',
                frameIndex: i,
                totalFrames,
                mediaId: frame.mediaId,
                timestamp: frame.timestamp,
                error: err instanceof Error ? err.message : 'Unknown error',
            });

            // Abort if >50% failed
            if (failedFrames > totalFrames / 2) {
                onProgress?.({
                    type: 'error',
                    totalFrames,
                    error: `Too many frame failures: ${failedFrames}/${totalFrames}`,
                });
                throw new Error(`Aborted: ${failedFrames}/${totalFrames} frames failed`);
            }
        }
    }

    console.error(`[VideoPrediction] All frames done: ${successCount} success, ${failedFrames} failed`);

    if (!runningSum || successCount === 0) {
        throw new Error('No frames were successfully processed');
    }

    // ─── Phase 2: Compute accumulated map ────────────────────────────

    onProgress?.({
        type: 'accumulating',
        totalFrames,
        successfulFrames: successCount,
    });

    const accumulated = new Float32Array(runningSum.length);
    for (let i = 0; i < accumulated.length; i++) {
        accumulated[i] = runningSum[i] / successCount;
    }

    // Free running sum
    runningSum = null;

    // ─── Phase 3: Hybrid saliency on accumulated map ─────────────────

    // Skip hybrid saliency + whitespace suppression for video.
    // Temporal averaging across frames already provides robust saliency.
    // Whitespace suppression is designed for isolated products, not video scenes.
    console.error('[VideoPrediction] Phase 3: skipping hybrid saliency + whitespace (video mode)');
    onProgress?.({ type: 'hybrid', totalFrames });

    const finalMap: Float32Array = accumulated;

    console.error('[VideoPrediction] Phase 4: computing final outputs');
    // ─── Phase 4: Compute final outputs ──────────────────────────────

    const autoPresets = computeAutoPresets(finalMap);
    const griddedAOIs = computeGriddedAOIs(finalMap, mapWidth, mapHeight);

    // Dense uniform sampling — stride-based single pass.
    // NMS fails on averaged maps (values too uniform), so we sample every Nth pixel.
    const DENSE_STEP = 8; // ~48×36 = ~1700 max points
    const rowStride = mapWidth * DENSE_STEP; // jump DENSE_STEP rows at a time
    const invW = 100 / mapWidth;
    const invH = 100 / mapHeight;
    const accumulatedHeatmapData: Array<{ x: number; y: number; value: number }> = [];

    for (let rowStart = 0; rowStart < finalMap.length; rowStart += rowStride) {
        const row = (rowStart / mapWidth) | 0;
        const yPct = row * invH;
        const rowEnd = Math.min(rowStart + mapWidth, finalMap.length);
        for (let idx = rowStart; idx < rowEnd; idx += DENSE_STEP) {
            const val = finalMap[idx];
            if (val > 0.05) {
                accumulatedHeatmapData.push({ x: (idx - rowStart) * invW, y: yPct, value: val });
            }
        }
    }
    console.error(`[VideoPrediction] Exported ${accumulatedHeatmapData.length} dense points (step=${DENSE_STEP})`);

    // Build temporal grid result
    const temporalGrid: TemporalGridCell[] = [];
    for (let gr = 0; gr < gridRows; gr++) {
        for (let gc = 0; gc < gridCols; gc++) {
            const cellIdx = gr * gridCols + gc;
            const colLabel = String.fromCharCode(65 + gc); // A, B, C, ...
            temporalGrid.push({
                label: `${colLabel}${gr + 1}`,
                row: gr,
                col: gc,
                timeSeries: gridAttention[cellIdx],
            });
        }
    }

    // Compute per-AOI attention filtered by time ranges
    const aoiAttention: Record<string, { totalAttention: number; frameCount: number }> = {};
    if (aoiTimeRanges && aoiTimeRanges.length > 0 && frameResults.length > 0) {
        for (const range of aoiTimeRanges) {
            let totalAtt = 0;
            let count = 0;
            for (const fr of frameResults) {
                if (fr.timestamp >= range.startTime && fr.timestamp <= range.endTime) {
                    // Sum attention values within this frame's heatmap
                    const frameAtt = fr.heatmapData.reduce((s, p) => s + p.value, 0);
                    totalAtt += frameAtt;
                    count++;
                }
            }
            aoiAttention[range.aoiId] = { totalAttention: totalAtt, frameCount: count };
        }
    }

    const processingTimeMs = Date.now() - startTime;

    onProgress?.({
        type: 'complete',
        totalFrames,
        failedFrames,
        processingTimeMs,
    });

    return {
        accumulatedHeatmapData,
        autoPresets,
        griddedAOIs,
        frames: frameResults,
        temporalGrid,
        ...(Object.keys(aoiAttention).length > 0 ? { aoiAttention } : {}),
        thermalMap: encodeThermalMap(finalMap),
        thermalMapWidth: mapWidth,
        thermalMapHeight: mapHeight,
        totalFrames,
        failedFrames,
        processingTimeMs,
    };
}

// ─── Pure helpers (exported for testing) ─────────────────────────────

/**
 * Encode a Float32Array saliency map to a base64 Uint8Array.
 * Maps float [0, 1] → uint8 [0, 255]. Full coverage, no sampling.
 */
export function encodeThermalMap(map: Float32Array): string {
    const uint8 = new Uint8Array(map.length);
    for (let i = 0; i < map.length; i++) {
        uint8[i] = Math.min(255, Math.max(0, Math.round(map[i] * 255)));
    }
    return Buffer.from(uint8.buffer).toString('base64');
}

/**
 * Generate temporal grid labels for a given grid size.
 */
export function buildGridLabels(cols: number, rows: number): string[] {
    const labels: string[] = [];
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            labels.push(`${String.fromCharCode(65 + c)}${r + 1}`);
        }
    }
    return labels;
}

/**
 * Filter frame results by AOI time range and compute total attention.
 * Pure function — no side effects.
 */
export function computeAoiTemporalAttention(
    frameResults: Array<{ timestamp: number; heatmapData: Array<{ value: number }> }>,
    aoiTimeRanges: AoiTimeRange[],
): Record<string, { totalAttention: number; frameCount: number }> {
    const result: Record<string, { totalAttention: number; frameCount: number }> = {};
    for (const range of aoiTimeRanges) {
        let totalAtt = 0;
        let count = 0;
        for (const fr of frameResults) {
            if (fr.timestamp >= range.startTime && fr.timestamp <= range.endTime) {
                const frameAtt = fr.heatmapData.reduce((s, p) => s + p.value, 0);
                totalAtt += frameAtt;
                count++;
            }
        }
        const previous = result[range.aoiId] ?? { totalAttention: 0, frameCount: 0 };
        result[range.aoiId] = { totalAttention: previous.totalAttention + totalAtt, frameCount: previous.frameCount + count };
    }
    return result;
}

// ─── TASED-Net video prediction (Python microservice) ───────────────

/**
 * Video saliency prediction via TASED-Net Python microservice.
 *
 * Calls the FastAPI service, receives raw Float32Array saliency maps,
 * then runs the same post-processing pipeline as TranSalNet to produce
 * an identical VideoPredictionResult.
 *
 * Used exclusively for VIDEO — images remain on TranSalNet ONNX.
 */
export async function predictVideoFramesTased(
    frames: VideoFrameInput[],
    threshold: number,
    _profile?: AnalysisProfile,
    onProgress?: ProgressCallback,
    gridConfig?: VideoGridConfig,
    aoiTimeRanges?: AoiTimeRange[],
): Promise<VideoPredictionResult> {
    const startTime = Date.now();
    const totalFrames = frames.length;

    const gridCols = Math.max(2, Math.min(5, gridConfig?.cols ?? DEFAULT_GRID_COLS));
    const gridRows = Math.max(2, Math.min(5, gridConfig?.rows ?? DEFAULT_GRID_ROWS));

    // Resolve absolute file paths for the Python service
    const tasedInputs = frames.map(f => ({
        path: getMediaPath(f.s3Key),
        timestamp: f.timestamp,
    }));

    // Call Python microservice with streaming progress
    const tasedResult: TasedResult = await predictWithTased(
        tasedInputs,
        (frame, total) => {
            onProgress?.({
                type: 'frame-complete',
                frameIndex: frame - 1,
                totalFrames: total,
                mediaId: frames[Math.min(frame - 1, frames.length - 1)].mediaId,
                timestamp: frames[Math.min(frame - 1, frames.length - 1)].timestamp,
            });
        },
    );

    onProgress?.({ type: 'accumulating', totalFrames, successfulFrames: totalFrames });

    // ─── Post-process raw saliency maps ─────────────────────────────

    const mapWidth = tasedResult.width;
    const mapHeight = tasedResult.height;

    // Build per-frame results + temporal grid + accumulated map
    const frameResults: VideoFrameResult[] = [];
    const gridAttention: number[][] = Array.from({ length: gridCols * gridRows }, () => []);
    const accumulated = new Float32Array(mapWidth * mapHeight);

    for (let i = 0; i < tasedResult.maps.length; i++) {
        const map = tasedResult.maps[i];

        // Accumulate for averaged map
        for (let j = 0; j < map.length; j++) {
            accumulated[j] += map[j];
        }

        // Extract per-frame heatmap points
        const heatmapData = extractHeatmapPoints(
            map, mapWidth, mapHeight,
            buildExtractOptions(threshold, 48),
        );
        frameResults.push({
            mediaId: frames[i].mediaId,
            timestamp: frames[i].timestamp,
            heatmapData,
        });

        // Compute per-cell attention for temporal grid
        for (let gr = 0; gr < gridRows; gr++) {
            for (let gc = 0; gc < gridCols; gc++) {
                const cellIdx = gr * gridCols + gc;
                gridAttention[cellIdx].push(
                    computeCellAverage(map, mapWidth, mapHeight, gr, gc, gridCols, gridRows),
                );
            }
        }
    }

    // Average accumulated map
    const invCount = 1 / totalFrames;
    for (let i = 0; i < accumulated.length; i++) {
        accumulated[i] *= invCount;
    }

    // ─── Compute final outputs (same as TranSalNet path) ────────────

    onProgress?.({ type: 'hybrid', totalFrames });

    const autoPresets = computeAutoPresets(accumulated);
    const griddedAOIs = computeGriddedAOIs(accumulated, mapWidth, mapHeight);

    // Dense uniform sampling for accumulated heatmap
    const DENSE_STEP = 8;
    const rowStride = mapWidth * DENSE_STEP;
    const invW = 100 / mapWidth;
    const invH = 100 / mapHeight;
    const accumulatedHeatmapData: Array<{ x: number; y: number; value: number }> = [];

    for (let rowStart = 0; rowStart < accumulated.length; rowStart += rowStride) {
        const row = (rowStart / mapWidth) | 0;
        const yPct = row * invH;
        const rowEnd = Math.min(rowStart + mapWidth, accumulated.length);
        for (let idx = rowStart; idx < rowEnd; idx += DENSE_STEP) {
            const val = accumulated[idx];
            // Skip negligible values
            accumulatedHeatmapData.push(
                ...(val > 0.05 ? [{ x: (idx - rowStart) * invW, y: yPct, value: val }] : []),
            );
        }
    }

    // Build temporal grid
    const temporalGrid: TemporalGridCell[] = [];
    for (let gr = 0; gr < gridRows; gr++) {
        for (let gc = 0; gc < gridCols; gc++) {
            const cellIdx = gr * gridCols + gc;
            const colLabel = String.fromCharCode(65 + gc);
            temporalGrid.push({
                label: `${colLabel}${gr + 1}`,
                row: gr,
                col: gc,
                timeSeries: gridAttention[cellIdx],
            });
        }
    }

    // Compute per-AOI temporal attention
    const aoiAttention = aoiTimeRanges?.length
        ? computeAoiTemporalAttention(frameResults, aoiTimeRanges)
        : undefined;

    const processingTimeMs = Date.now() - startTime;

    onProgress?.({ type: 'complete', totalFrames, failedFrames: 0, processingTimeMs });

    return {
        accumulatedHeatmapData,
        autoPresets,
        griddedAOIs,
        frames: frameResults,
        temporalGrid,
        ...(aoiAttention ? { aoiAttention } : {}),
        thermalMap: encodeThermalMap(accumulated),
        thermalMapWidth: mapWidth,
        thermalMapHeight: mapHeight,
        totalFrames,
        failedFrames: 0,
        processingTimeMs,
    };
}

// ─── DINO render-video (server-side MP4 generation) ─────────────────

export interface VideoRenderHeatmapResult {
    /** Relative media path to rendered video (usable with getMediaUrl) */
    heatmapVideoPath: string;
    /** Public URL to rendered side-by-side video */
    heatmapVideoUrl: string;
    /** Public URL to overlay-only video (heatmap without original) */
    overlayOnlyUrl: string;
    /** Per-frame grid metadata */
    gridMetadata: RenderVideoResult['frames'];
    attentionGrid: AttentionGrid;
    durationS: number;
    fps: number;
    totalFrames: number;
    processedFrames: number;
    processingTimeMs: number;
}

/** Find ffmpeg binary — checks imageio-ffmpeg's bundled location, then PATH. */
export function findFfmpeg(pythonDir: string): string {
    // imageio-ffmpeg bundles ffmpeg inside site-packages/imageio_ffmpeg/binaries/
    // Check both lib and lib64 (cPanel uses lib64)
    for (const libDir of ['lib', 'lib64']) {
        const binariesDir = path.join(pythonDir, 'venv', libDir);
        if (!fs.existsSync(binariesDir)) continue;
        try {
            const walkForFfmpeg = (dir: string): string | null => {
                for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                    const full = path.join(dir, entry.name);
                    if (entry.isDirectory()) {
                        const found = walkForFfmpeg(full);
                        if (found) return found;
                    } else if (entry.name.startsWith('ffmpeg') && !entry.name.endsWith('.exe')) {
                        if (full.includes('imageio_ffmpeg')) return full;
                    }
                }
                return null;
            };
            const found = walkForFfmpeg(binariesDir);
            if (found) return found;
        } catch { /* continue */ }
    }
    return 'ffmpeg';
}

function readFfmpegStderr(ffmpeg: string, args: string[]): Promise<string> {
    return new Promise((resolve) => {
        execFile(ffmpeg, args, (_error, _stdout, stderr) => resolve(String(stderr ?? '')));
    });
}

/**
 * Extract a single frame from a video at the midpoint. Returns path to a temp JPEG.
 * Caller must delete the file when done.
 */
export async function extractVideoFrame(videoPath: string, seekS?: number): Promise<string> {
    const pythonDir = path.resolve(__dirname, '../../../python-saliency');
    const ffmpeg = findFfmpeg(pythonDir);

    if (seekS !== undefined) return writeVideoFrame(ffmpeg, videoPath, seekS, `${videoPath}.${Math.round(seekS * 10)}.thumb.jpg`);

    let durationS = 2;
    const probeStderr = await readFfmpegStderr(ffmpeg, ['-i', videoPath, '-f', 'null', '-t', '0', '-']);
    const match = probeStderr.match(/Duration:\s*(\d+):(\d+):(\d+)\.(\d+)/);
    if (match) {
        durationS = parseInt(match[1]) * 3600 + parseInt(match[2]) * 60 + parseInt(match[3]) + parseInt(match[4]) / 100;
    } else {
        console.error(JSON.stringify({ event: 'video_duration_probe_failed', videoPath, ffmpeg, stderrTail: probeStderr.slice(-400) }));
    }

    return writeVideoFrame(ffmpeg, videoPath, Math.max(0, durationS / 2), videoPath + '.thumb.jpg');
}

async function writeVideoFrame(ffmpeg: string, videoPath: string, seekS: number, outPath: string): Promise<string> {
    await execFileAsync(ffmpeg, [
        '-ss', String(seekS),
        '-i', videoPath,
        '-frames:v', '1',
        '-q:v', '2',
        '-y', outPath,
    ]);
    return outPath;
}

/**
 * Re-encode a video to H.264 MP4 via ffmpeg. Runs AFTER Python exits
 * so they don't share memory. Returns the final .mp4 path.
 */
async function reencodeToH264(srcPath: string): Promise<string> {

    const finalPath = srcPath.replace(/\.[^.]+$/, '.mp4');
    const tmpPath = srcPath + '.h264.mp4';

    // ponytail: imageio-ffmpeg bundles ffmpeg deep inside the package, not in venv/bin
    const pythonDir = path.resolve(__dirname, '../../../python-saliency');
    const ffmpeg = findFfmpeg(pythonDir);

    try {
        await execFileAsync(ffmpeg, [
            '-y', '-i', srcPath,
            '-c:v', 'libx264', '-preset', 'ultrafast',
            '-crf', '28', '-pix_fmt', 'yuv420p', '-threads', '1',
            '-movflags', '+faststart', tmpPath,
        ]);
        fs.renameSync(tmpPath, finalPath);
        // Clean source if different extension
        if (path.resolve(srcPath) !== path.resolve(finalPath) && fs.existsSync(srcPath)) {
            fs.unlinkSync(srcPath);
        }
        console.error(`[reencodeToH264] ${finalPath} (${Math.round(fs.statSync(finalPath).size / 1024)}KB)`);
    } catch (err) {
        console.error(`[reencodeToH264] ffmpeg failed for ${srcPath}:`, err);
        // Fallback: use the mp4v file as-is (MPEG-4 Part 2 plays in most browsers)
        if (fs.existsSync(srcPath)) return srcPath;
        throw err;
    }
    return finalPath;
}

export function buildDownscaleArgs(inputPath: string, outputPath: string, maxDim: number): string[] {
    const fitWithinMaxDim = `scale='if(gte(iw,ih),min(${maxDim},iw),-2)':'if(gte(iw,ih),-2,min(${maxDim},ih))'`;
    return [
        '-y', '-i', inputPath, '-an', '-vf', fitWithinMaxDim,
        '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', '-pix_fmt', 'yuv420p', '-threads', '1',
        outputPath,
    ];
}

async function downscaleForRender(videoPath: string, maxDim: number): Promise<string> {
    const pythonDir = path.resolve(__dirname, '../../../python-saliency');
    const downscaledPath = path.join(os.tmpdir(), `render-input-${Date.now()}.mp4`);
    await execFileAsync(findFfmpeg(pythonDir), buildDownscaleArgs(videoPath, downscaledPath, maxDim));
    return downscaledPath;
}

/**
 * Render a video with DINO attention heatmap via Python subprocess.
 *
 * Calls render_cli.py directly — no HTTP, no uvicorn, no socket issues.
 * Python writes mp4v, exits. Node re-encodes to H.264 separately.
 */
export async function renderVideoHeatmap(
    videoS3Key: string,
    researchId: string,
    options: {
        gridRows?: number;
        gridCols?: number;
        rotation?: number;
        flipHeatmapV?: boolean;
        logoPath?: string;
    } = {},
    onProgress?: ProgressCallback,
): Promise<VideoRenderHeatmapResult> {
    const startTime = Date.now();
    const maxDim = Number(process.env.VIDEO_MAX_DIM ?? '640');
    const videoPath = await downscaleForRender(getMediaPath(videoS3Key), maxDim);
    try {
        return await renderDownscaledVideo(videoPath, videoS3Key, startTime, options, onProgress);
    } finally {
        fs.rmSync(videoPath, { force: true });
    }
}

const HEATMAP_VIDEO_FILENAME = /^heatmap_\d+\.mp4$/;

export function removeHeatmapVideoFiles(researchId: string, heatmapVideoPath: unknown): void {
    if (heatmapVideoPath === undefined) return;
    const isOwnHeatmap = typeof heatmapVideoPath === 'string'
        && path.posix.dirname(heatmapVideoPath) === `research/${researchId}`
        && HEATMAP_VIDEO_FILENAME.test(path.posix.basename(heatmapVideoPath));
    if (!isOwnHeatmap) {
        console.error(JSON.stringify({ event: 'heatmap_cleanup_skipped', researchId, heatmapVideoPath }));
        return;
    }
    const stem = getMediaPath(heatmapVideoPath).replace(/\.mp4$/, '');
    [`${stem}.mp4`, `${stem}_only.mp4`, `${stem}.meta.json`].forEach((file) => fs.rmSync(file, { force: true }));
}

async function renderDownscaledVideo(
    videoPath: string,
    videoS3Key: string,
    startTime: number,
    options: { gridRows?: number; gridCols?: number; rotation?: number; flipHeatmapV?: boolean; logoPath?: string },
    onProgress?: ProgressCallback,
): Promise<VideoRenderHeatmapResult> {

    const outputFilename = `heatmap_${Date.now()}.mp4`;
    const outputRelative = path.join(path.dirname(videoS3Key), outputFilename);
    const outputAbsolute = getMediaPath(outputRelative);

    const outputDir = path.dirname(outputAbsolute);
    fs.mkdirSync(outputDir, { recursive: true });

    const rows = options.gridRows ?? 3;
    const cols = options.gridCols ?? 3;

    // ponytail: subprocess > HTTP. No sockets to drop, no event loops to block.
    const pythonDir = path.resolve(__dirname, '../../../python-saliency');
    const venvPython = path.join(pythonDir, 'venv', 'bin', 'python');
    const cliScript = path.join(pythonDir, 'render_cli.py');

    const args = [
        cliScript,
        videoPath,
        outputAbsolute,
        '--grid', `${rows}x${cols}`,
        '--rotation', String(options.rotation ?? -1),
        '--alpha', '0.6',
        '--sample', process.env.VIDEO_SAMPLE_INTERVAL ?? '2.0',
        '--maxdim', process.env.VIDEO_MAX_DIM ?? '640',
    ];
    options.flipHeatmapV && args.push('--flip');
    options.logoPath && args.push('--logo', options.logoPath);

    console.error(`[renderVideoHeatmap] Spawning: ${venvPython} ${args.join(' ')}`);

    const result = await new Promise<RenderVideoResult & { attentionGrid: AttentionGrid }>((resolve, reject) => {
        const proc = spawn(venvPython, args, { cwd: pythonDir, stdio: ['ignore', 'pipe', 'pipe'] });

        let stdout = '';
        let stderr = '';

        proc.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString(); });
        proc.stderr.on('data', (chunk: Buffer) => {
            const line = chunk.toString();
            stderr += line;
            // Forward keyframe progress to SSE
            const match = line.match(/keyframe (\d+)\/(\d+)/);
            match && onProgress?.({
                type: 'frame-complete',
                frameIndex: parseInt(match[1]) - 1,
                totalFrames: parseInt(match[2]),
                mediaId: '',
                timestamp: 0,
            });
        });

        proc.on('close', (code: number) => {
            console.error(`[renderVideoHeatmap] Process exited with code ${code}`);
            stderr && console.error(`[renderVideoHeatmap] stderr:\n${stderr}`);

            try {
                const parsed = JSON.parse(stdout);
                resolve({
                    outputPath: parsed.output_path,
                    overlayOnlyPath: parsed.overlay_only_path,
                    durationS: parsed.duration_s,
                    fps: parsed.fps,
                    totalFrames: parsed.total_frames,
                    processedFrames: parsed.processed_frames,
                    frames: parsed.frames,
                    attentionGrid: {
                        version: ATTENTION_GRID_VERSION,
                        durationS: parsed.duration_s,
                        intervalS: parsed.sample_interval_s,
                        gridSize: ATTENTION_GRID_SIZE,
                        frames: parsed.attention_frames,
                    },
                });
            } catch (e) {
                reject(new Error(`render_cli.py failed (code ${code}): ${stderr.slice(-500)}`));
            }
        });

        proc.on('error', (err: Error) => reject(new Error(`Failed to spawn render_cli.py: ${err.message}`)));
    });

    // ponytail: H.264 re-encode runs AFTER Python exits — separate memory budget
    const reencoded = await reencodeToH264(result.outputPath);
    const overlayReencoded = await reencodeToH264(result.overlayOnlyPath);
    fs.rmSync(outputAbsolute.replace(/\.mp4$/, '.meta.json'), { force: true });

    const processingTimeMs = Date.now() - startTime;

    onProgress?.({
        type: 'complete',
        totalFrames: result.totalFrames,
        failedFrames: 0,
        processingTimeMs,
    });

    const overlayOnlyRelative = path.join(path.dirname(outputRelative), path.basename(overlayReencoded));

    return {
        heatmapVideoPath: outputRelative,
        heatmapVideoUrl: getMediaUrl(outputRelative),
        overlayOnlyUrl: getMediaUrl(overlayOnlyRelative),
        gridMetadata: result.frames,
        attentionGrid: result.attentionGrid,
        durationS: result.durationS,
        fps: result.fps,
        totalFrames: result.totalFrames,
        processedFrames: result.processedFrames,
        processingTimeMs,
    };
}

/**
 * Poll for the .meta.json sidecar file that Python writes alongside the MP4.
 * Retries every 5s until the file appears or timeout.
 */
async function pollForSidecar(
    metaPath: string,
    mp4Path: string,
    timeoutMs: number,
): Promise<RenderVideoResult> {
    const deadline = Date.now() + timeoutMs;
    const POLL_INTERVAL = 5_000;

    while (Date.now() < deadline) {
        const metaExists = fs.existsSync(metaPath);
        const mp4Exists = fs.existsSync(mp4Path);

        if (metaExists && mp4Exists) {
            const raw = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
            return {
                outputPath: raw.output_path,
                overlayOnlyPath: raw.overlay_only_path ?? '',
                durationS: raw.duration_s,
                fps: raw.fps,
                totalFrames: raw.total_frames,
                processedFrames: raw.processed_frames,
                frames: raw.frames,
            };
        }

        console.error(`[pollForSidecar] Waiting... mp4=${mp4Exists} meta=${metaExists}`);
        await new Promise(r => setTimeout(r, POLL_INTERVAL));
    }

    throw new Error('Render sidecar not found within timeout — Python may still be processing');
}
