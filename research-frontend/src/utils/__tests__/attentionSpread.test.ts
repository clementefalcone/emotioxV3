import { describe, expect, it } from 'vitest';
import { buildAttentionSpreadSegments, measureAttentionSpread, summarizeAttentionSpread } from '../attentionSpread';

const GRID_SIZE = 14;
const withHotCells = (hotCells: number[]): number[] =>
    Array.from({ length: GRID_SIZE * GRID_SIZE }, (_, cell) => (hotCells.includes(cell) ? 255 : 0));

describe('measureAttentionSpread', () => {
    it('counts touching salient cells as one region', () => {
        expect(measureAttentionSpread(withHotCells([0, 1, 14, 15]), GRID_SIZE)).toEqual({ areaPercent: 2, regionCount: 1 });
    });

    it('counts separated salient cells as distinct regions', () => {
        expect(measureAttentionSpread(withHotCells([0, 13, 182, 195]), GRID_SIZE).regionCount).toBe(4);
    });

    it('does not join cells that only touch diagonally or wrap across rows', () => {
        expect(measureAttentionSpread(withHotCells([0, 15]), GRID_SIZE).regionCount).toBe(2);
        expect(measureAttentionSpread(withHotCells([13, 14]), GRID_SIZE).regionCount).toBe(2);
    });

    it('ignores values below the salient threshold', () => {
        expect(measureAttentionSpread(Array.from({ length: 196 }, () => 127), GRID_SIZE)).toEqual({ areaPercent: 0, regionCount: 0 });
    });
});

describe('summarizeAttentionSpread', () => {
    it('averages keyframes into time buckets and skips empty buckets', () => {
        const grid = {
            version: 'attention-grid-v1' as const,
            durationS: 4,
            intervalS: 1,
            gridSize: 14 as const,
            frames: [
                { t: 0, v: withHotCells([0]) },
                { t: 1, v: withHotCells([0, 100]) },
                { t: 3, v: withHotCells([0, 50, 100, 150]) },
            ],
        };
        expect(summarizeAttentionSpread(grid, 2)).toEqual([
            { t: 1, areaPercent: 0.8, regionCount: 1.5 },
            { t: 3, areaPercent: 2, regionCount: 4 },
        ]);
    });
});

describe('buildAttentionSpreadSegments', () => {
    it('turns buckets into start/end segments for the AI prompt', () => {
        const grid = {
            version: 'attention-grid-v1' as const,
            durationS: 4,
            intervalS: 1,
            gridSize: 14 as const,
            frames: [{ t: 0, v: withHotCells([0]) }, { t: 3, v: withHotCells([0, 50]) }],
        };
        expect(buildAttentionSpreadSegments(grid, 2)).toEqual([
            { startS: 0, endS: 2, regionCount: 1, areaPercent: 0.5 },
            { startS: 2, endS: 4, regionCount: 2, areaPercent: 1 },
        ]);
    });
});
