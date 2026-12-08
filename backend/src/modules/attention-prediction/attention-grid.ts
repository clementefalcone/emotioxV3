import fs from 'fs';
import pool from '../../config/database';
import { ensureDirectoryExists, getMediaPath, getMediaUrl } from '../../config/local-storage';
import { parseJsonRecord } from '../public/public.types';

export const ATTENTION_GRID_VERSION = 'attention-grid-v1';
export const ATTENTION_GRID_SIZE = 14;
export const ATTENTION_GRID_CELLS = ATTENTION_GRID_SIZE * ATTENTION_GRID_SIZE;
export const MAX_ATTENTION_GRID_FRAMES = 10_800;
export const MAX_ATTENTION_GRID_INTERVAL_S = 10;

export interface AttentionGridFrame {
    t: number;
    v: number[];
}

export interface AttentionGrid {
    version: typeof ATTENTION_GRID_VERSION;
    durationS: number;
    intervalS: number;
    gridSize: typeof ATTENTION_GRID_SIZE;
    frames: AttentionGridFrame[];
}

const isPositiveFinite = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value > 0;

const isAttentionByte = (value: unknown): boolean =>
    Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 255;

const findFrameError = (frame: unknown, index: number, durationS: number, previousT: number): string | undefined => {
    const { t, v } = (frame ?? {}) as { t?: unknown; v?: unknown };
    if (typeof t !== 'number' || !Number.isFinite(t) || t < 0 || t > durationS) {
        return `frames[${index}].t must be a number between 0 and durationS (${durationS})`;
    }
    if (t <= previousT) return `frames[${index}].t (${t}) must be greater than frames[${index - 1}].t (${previousT})`;
    if (!Array.isArray(v) || v.length !== ATTENTION_GRID_CELLS) {
        return `frames[${index}].v must be an array of ${ATTENTION_GRID_CELLS} values`;
    }
    if (!v.every(isAttentionByte)) return `frames[${index}].v values must be integers between 0 and 255`;
    return undefined;
};

export const parseAttentionGrid = (body: unknown): AttentionGrid | string => {
    const { version, durationS, intervalS, gridSize, frames } = (body ?? {}) as Record<string, unknown>;
    if (version !== ATTENTION_GRID_VERSION) return `Field "version" must be "${ATTENTION_GRID_VERSION}"`;
    if (gridSize !== ATTENTION_GRID_SIZE) return `Field "gridSize" must be ${ATTENTION_GRID_SIZE}`;
    if (!isPositiveFinite(durationS)) return 'Field "durationS" must be a positive number';
    if (!isPositiveFinite(intervalS) || intervalS > MAX_ATTENTION_GRID_INTERVAL_S) {
        return `Field "intervalS" must be a positive number up to ${MAX_ATTENTION_GRID_INTERVAL_S}`;
    }
    if (!Array.isArray(frames) || frames.length === 0) return 'Field "frames" must be a non-empty array';
    if (frames.length > MAX_ATTENTION_GRID_FRAMES) {
        return `Field "frames" has ${frames.length} items, max ${MAX_ATTENTION_GRID_FRAMES}`;
    }
    for (let index = 0; index < frames.length; index++) {
        const previousT = index === 0 ? -1 : (frames[index - 1] as AttentionGridFrame).t;
        const frameError = findFrameError(frames[index], index, durationS, previousT);
        if (frameError) return frameError;
    }
    return { version, durationS, intervalS, gridSize, frames: frames as AttentionGridFrame[] };
};

export interface StoredAttentionGrid {
    attentionGridUrl: string;
    attentionGridPath: string;
    attentionGridMeta: { durationS: number; intervalS: number; frameCount: number };
    processedAt: string;
}

const buildAttentionGridPath = (researchId: string, mediaId: string): string =>
    `research/${researchId}/attention-grid_${mediaId}.json`;

export const deleteAttentionGrid = async (researchId: string, mediaId: string): Promise<void> => {
    await fs.promises.rm(getMediaPath(buildAttentionGridPath(researchId, mediaId)), { force: true });
};

export const writeAttentionGridFile = async (
    researchId: string,
    mediaId: string,
    grid: AttentionGrid,
): Promise<Omit<StoredAttentionGrid, 'processedAt'>> => {
    const attentionGridPath = buildAttentionGridPath(researchId, mediaId);
    const absolutePath = getMediaPath(attentionGridPath);
    ensureDirectoryExists(absolutePath);
    await fs.promises.writeFile(absolutePath, JSON.stringify(grid));
    return {
        attentionGridUrl: getMediaUrl(attentionGridPath),
        attentionGridPath,
        attentionGridMeta: { durationS: grid.durationS, intervalS: grid.intervalS, frameCount: grid.frames.length },
    };
};

export const storeAttentionGrid = async (
    researchId: string,
    mediaId: string,
    grid: AttentionGrid,
): Promise<StoredAttentionGrid | undefined> => {
    const researchResult = await pool.query('SELECT config FROM researches WHERE id = ? AND deleted_at IS NULL', [researchId]);
    const config = parseJsonRecord(researchResult.rows[0]?.config);
    const stimuli = Array.isArray(config.stimuli) ? (config.stimuli as Array<Record<string, unknown>>) : [];
    if (!stimuli.some((stimulus) => stimulus.mediaId === mediaId)) return undefined;

    const stored: StoredAttentionGrid = {
        ...(await writeAttentionGridFile(researchId, mediaId, grid)),
        processedAt: new Date().toISOString(),
    };
    const updatedStimuli = stimuli.map((stimulus) => (stimulus.mediaId === mediaId ? { ...stimulus, ...stored } : stimulus));
    await pool.query('UPDATE researches SET config = ? WHERE id = ?', [JSON.stringify({ ...config, stimuli: updatedStimuli }), researchId]);
    return stored;
};
