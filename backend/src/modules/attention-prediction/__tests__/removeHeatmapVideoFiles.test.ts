import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { removeHeatmapVideoFiles } from '../video-prediction.service';

const { mediaRoot } = vi.hoisted(() => ({ mediaRoot: `${process.env.TMPDIR ?? '/tmp'}/heatmap-cleanup-${process.pid}` }));
vi.mock('../../../config/local-storage', () => ({
    getMediaPath: (relativePath: string) => path.join(mediaRoot, relativePath),
    getMediaUrl: (relativePath: string) => `/api/media/${relativePath}`,
}));


const researchDir = path.join(mediaRoot, 'research', 'r1');
const heatmapFiles = ['heatmap_100.mp4', 'heatmap_100_only.mp4', 'heatmap_100.meta.json'];

describe('removeHeatmapVideoFiles', () => {
    beforeEach(() => {
        fs.mkdirSync(researchDir, { recursive: true });
        [...heatmapFiles, 'heatmap_200.mp4', 'video.mp4'].forEach((name) => fs.writeFileSync(path.join(researchDir, name), 'x'));
    });

    afterEach(() => fs.rmSync(mediaRoot, { recursive: true, force: true }));

    it('removes the previous render and its overlay and sidecar only', () => {
        removeHeatmapVideoFiles('r1', 'research/r1/heatmap_100.mp4');
        expect(fs.readdirSync(researchDir).sort()).toEqual(['heatmap_200.mp4', 'video.mp4']);
    });

    it.each([
        ['another research', 'research/r2/heatmap_100.mp4'],
        ['a non-heatmap file', 'research/r1/video.mp4'],
        ['a traversal path', 'research/r1/../r1/heatmap_100.mp4'],
        ['a non-string value', 42],
    ])('keeps every file for %s', (_label, heatmapVideoPath) => {
        removeHeatmapVideoFiles('r1', heatmapVideoPath);
        expect(fs.readdirSync(researchDir)).toHaveLength(5);
    });
});
