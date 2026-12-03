import { describe, expect, it } from 'vitest';
import {
    ATTENTION_GRID_CELLS,
    MAX_ATTENTION_GRID_FRAMES,
    parseAttentionGrid,
} from '../attention-grid';

const buildGrid = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    version: 'attention-grid-v1',
    durationS: 3,
    intervalS: 1,
    gridSize: 14,
    frames: [0, 1, 2].map((t) => ({ t, v: new Array(ATTENTION_GRID_CELLS).fill(128) })),
    ...overrides,
});

describe('parseAttentionGrid', () => {
    it('accepts a valid grid and keeps only contract fields', () => {
        const parsed = parseAttentionGrid(buildGrid({ extra: 'dropped' }));
        expect(typeof parsed).toBe('object');
        expect(parsed).not.toHaveProperty('extra');
        expect((parsed as { frames: unknown[] }).frames).toHaveLength(3);
    });

    it.each([
        ['unknown version', { version: 'attention-grid-v2' }, 'version'],
        ['wrong grid size', { gridSize: 16 }, 'gridSize'],
        ['missing duration', { durationS: undefined }, 'durationS'],
        ['interval above max', { intervalS: 11 }, 'intervalS'],
        ['empty frames', { frames: [] }, 'frames'],
        ['too many frames', { frames: new Array(MAX_ATTENTION_GRID_FRAMES + 1).fill({ t: 0, v: [] }) }, `max ${MAX_ATTENTION_GRID_FRAMES}`],
        ['frame past duration', { frames: [{ t: 4, v: new Array(ATTENTION_GRID_CELLS).fill(0) }] }, 'frames[0].t'],
        ['non-increasing t', { frames: [0, 0].map((t) => ({ t, v: new Array(ATTENTION_GRID_CELLS).fill(0) })) }, 'frames[1].t'],
        ['short cell array', { frames: [{ t: 0, v: [1, 2, 3] }] }, 'frames[0].v must be an array of 196'],
        ['out of range value', { frames: [{ t: 0, v: [...new Array(ATTENTION_GRID_CELLS - 1).fill(0), 256] }] }, 'integers between 0 and 255'],
        ['non-integer value', { frames: [{ t: 0, v: [...new Array(ATTENTION_GRID_CELLS - 1).fill(0), 0.5] }] }, 'integers between 0 and 255'],
    ])('rejects %s', (_label, overrides, expectedMessage) => {
        const parsed = parseAttentionGrid(buildGrid(overrides));
        expect(typeof parsed).toBe('string');
        expect(parsed).toContain(expectedMessage);
    });

    it('rejects a non-object body', () => {
        expect(parseAttentionGrid(null)).toContain('version');
    });
});
