import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { FolderOpen, Loader2, Play, Square, Trash2 } from 'lucide-react';
import { mediaService, resolveMediaUrl } from '../../services/media.service';
import { computeAttentionGrid, type AttentionGrid, type AttentionGridProgress } from '../../utils/videoAttentionGrid';
import { findFrameIndexAt, paintGridFrame } from '../../utils/attentionGridOverlay';
import { buildHeatmapPalette } from '../results/cognitive-task/components/paintHeatmap';
import { cn } from '../../lib/utils';
import { findLocalVideo, rememberLocalVideo } from '../../utils/localVideoRegistry';

const KEYFRAME_INTERVALS_S = [1, 0.5] as const;
const DURATION_TOLERANCE_S = 1;

export interface LocalVideoAttentionMeta {
    durationS: number;
    intervalS: number;
    frameCount: number;
}

interface LocalVideoAttentionCardProps {
    researchId: string;
    mediaId: string;
    name: string;
    attentionGridUrl?: string;
    attentionGridMeta?: LocalVideoAttentionMeta;
    isDeleting: boolean;
    onDelete: () => void;
    onGridStored: () => void;
}

const useAttentionGrid = (attentionGridUrl: string | undefined): { grid: AttentionGrid | null; loadError: string | null } => {
    const [grid, setGrid] = useState<AttentionGrid | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    useEffect(() => {
        setGrid(null);
        setLoadError(null);
        if (!attentionGridUrl) return;
        const controller = new AbortController();
        const gridUrl = resolveMediaUrl(attentionGridUrl);
        fetch(gridUrl, { signal: controller.signal })
            .then(async (response) => {
                if (!response.ok) throw new Error(`Attention grid ${gridUrl} returned HTTP ${response.status}`);
                setGrid(await response.json() as AttentionGrid);
            })
            .catch((error: unknown) => {
                if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : String(error));
            });
        return () => controller.abort();
    }, [attentionGridUrl]);
    return { grid, loadError };
};

const BYTES_PER_MB = 1024 * 1024;

const describeProgressPercent = (progress: AttentionGridProgress): number => {
    if (progress.totalFrames > 0) return Math.round((progress.processedFrames / progress.totalFrames) * 100);
    if (progress.totalBytes > 0) return Math.round((progress.downloadedBytes / progress.totalBytes) * 100);
    return 0;
};

const describeProgress = (progress: AttentionGridProgress): string => {
    if (progress.totalFrames > 0) {
        return `Keyframe ${progress.processedFrames}/${progress.totalFrames} · ${describeProgressPercent(progress)}% · ${progress.backend.toUpperCase()}`;
    }
    if (progress.totalBytes > 0) {
        return `Downloading attention model ${Math.round(progress.downloadedBytes / BYTES_PER_MB)} / ${Math.round(progress.totalBytes / BYTES_PER_MB)} MB (first time only)`;
    }
    return 'Loading attention model…';
};

export const LocalVideoAttentionCard = ({
    researchId,
    mediaId,
    name,
    attentionGridUrl,
    attentionGridMeta,
    isDeleting,
    onDelete,
    onGridStored,
}: LocalVideoAttentionCardProps) => {
    const [localVideo, setLocalVideo] = useState(() => findLocalVideo(mediaId));
    const [intervalS, setIntervalS] = useState<number>(KEYFRAME_INTERVALS_S[0]);
    const [progress, setProgress] = useState<AttentionGridProgress | null>(null);
    const [processError, setProcessError] = useState<string | null>(null);
    const [videoDurationS, setVideoDurationS] = useState<number | null>(null);
    const abortRef = useRef<AbortController | null>(null);
    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const { grid, loadError } = useAttentionGrid(attentionGridUrl);
    const palette = useMemo(() => buildHeatmapPalette('lab'), []);
    const isProcessing = progress !== null;

    useEffect(() => () => abortRef.current?.abort(), []);

    const handleFileSelected = useCallback((event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;
        setLocalVideo(rememberLocalVideo(mediaId, file));
        setVideoDurationS(null);
    }, [mediaId]);

    const handleProcess = useCallback(async () => {
        if (!localVideo) return;
        const controller = new AbortController();
        abortRef.current = controller;
        setProcessError(null);
        setProgress({ processedFrames: 0, totalFrames: 0, backend: '', downloadedBytes: 0, totalBytes: 0 });
        try {
            const computed = await computeAttentionGrid(localVideo.url, { intervalS, signal: controller.signal, onProgress: setProgress });
            await mediaService.uploadVideoAttentionGrid(researchId, mediaId, computed);
            onGridStored();
        } catch (error: unknown) {
            if (!controller.signal.aborted) setProcessError(error instanceof Error ? error.message : String(error));
        } finally {
            abortRef.current = null;
            setProgress(null);
        }
    }, [localVideo, intervalS, researchId, mediaId, onGridStored]);

    useEffect(() => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        const context = canvas?.getContext('2d');
        if (!video || !canvas || !context || !grid) return;
        let callbackId = 0;
        const paintCurrentFrame = (): void => {
            if (canvas.width !== video.videoWidth) canvas.width = video.videoWidth;
            if (canvas.height !== video.videoHeight) canvas.height = video.videoHeight;
            paintGridFrame(context, grid.frames[findFrameIndexAt(grid.frames, video.currentTime)].v, palette);
        };
        const paintEachVideoFrame = (): void => {
            paintCurrentFrame();
            callbackId = video.requestVideoFrameCallback(paintEachVideoFrame);
        };
        callbackId = video.requestVideoFrameCallback(paintEachVideoFrame);
        video.addEventListener('loadeddata', paintCurrentFrame);
        video.addEventListener('seeked', paintCurrentFrame);
        if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) paintCurrentFrame();
        return () => {
            video.cancelVideoFrameCallback(callbackId);
            video.removeEventListener('loadeddata', paintCurrentFrame);
            video.removeEventListener('seeked', paintCurrentFrame);
        };
    }, [grid, localVideo, palette]);

    const isFileNameMismatch = localVideo !== null && localVideo.fileName !== name;
    const isDurationMismatch = attentionGridMeta !== undefined && videoDurationS !== null
        && Math.abs(videoDurationS - attentionGridMeta.durationS) > DURATION_TOLERANCE_S;
    const progressPercent = progress ? describeProgressPercent(progress) : 0;

    return (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-gray-100 bg-white shadow-sm">
            <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
                <div className="min-w-0">
                    <h2 className="truncate text-sm font-semibold text-slate-900">{name}</h2>
                    <p className="text-xs text-slate-500">
                        {attentionGridMeta
                            ? `Processed locally · ${attentionGridMeta.frameCount} keyframes every ${attentionGridMeta.intervalS}s`
                            : 'Long video processed on this computer · not uploaded'}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={onDelete}
                    disabled={isDeleting || isProcessing}
                    className="rounded-md p-1.5 text-gray-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                    title="Remove stimulus"
                >
                    <Trash2 className="h-4 w-4" />
                </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 border-b bg-slate-50 px-4 py-2.5">
                <label className="flex cursor-pointer items-center gap-2 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-100">
                    <FolderOpen className="h-3.5 w-3.5" />
                    {localVideo ? 'Change video file' : 'Select video file'}
                    <input type="file" accept="video/*" className="hidden" onChange={handleFileSelected} disabled={isProcessing} />
                </label>
                <div className="flex items-center gap-1">
                    <span className="text-xs text-gray-500">Keyframe every</span>
                    {KEYFRAME_INTERVALS_S.map((interval) => (
                        <button
                            key={interval}
                            type="button"
                            onClick={() => setIntervalS(interval)}
                            disabled={isProcessing}
                            className={cn(
                                'rounded px-2.5 py-1 text-xs font-medium transition-colors',
                                intervalS === interval ? 'bg-slate-800 text-white' : 'border border-gray-200 bg-white text-gray-600 hover:bg-gray-100',
                            )}
                        >
                            {interval}s
                        </button>
                    ))}
                </div>
                {isProcessing ? (
                    <button
                        type="button"
                        onClick={() => abortRef.current?.abort()}
                        className="flex items-center gap-2 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-100"
                    >
                        <Square className="h-3.5 w-3.5" /> Cancel
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={() => void handleProcess()}
                        disabled={!localVideo}
                        className="flex items-center gap-2 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
                    >
                        <Play className="h-3.5 w-3.5" /> {attentionGridUrl ? 'Reprocess video' : 'Process video'}
                    </button>
                )}
            </div>

            {isProcessing ? (
                <div className="flex items-center gap-3 border-b px-4 py-2 text-xs text-slate-600">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>{describeProgress(progress)}</span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                        <div className="h-full bg-blue-600 transition-all" style={{ width: `${progressPercent}%` }} />
                    </div>
                </div>
            ) : null}

            {[processError, loadError, isFileNameMismatch ? `Selected file "${localVideo?.fileName}" differs from "${name}".` : null,
                isDurationMismatch ? `Video lasts ${videoDurationS?.toFixed(1)}s but the heatmap was computed for ${attentionGridMeta?.durationS.toFixed(1)}s. Select the original file.` : null]
                .filter((message): message is string => message !== null)
                .map((message) => (
                    <p key={message} className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-800">{message}</p>
                ))}

            <div className="flex min-h-0 flex-1 items-center justify-center bg-slate-100 p-4">
                {localVideo ? (
                    <div className="relative inline-block max-w-full">
                        <video
                            ref={videoRef}
                            src={localVideo.url}
                            controls
                            muted
                            playsInline
                            onLoadedMetadata={(event) => setVideoDurationS(event.currentTarget.duration)}
                            className="block max-h-[65vh] max-w-full"
                        />
                        {grid ? <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" /> : null}
                    </div>
                ) : (
                    <p className="max-w-sm text-center text-sm text-slate-500">
                        {attentionGridUrl
                            ? `The heatmap is saved. Select "${name}" from this computer to watch it over the video.`
                            : `Select "${name}" from this computer. It is processed here and only the heatmap data is sent to the server.`}
                    </p>
                )}
            </div>
        </div>
    );
};
