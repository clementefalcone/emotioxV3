import { describe, expect, it } from 'vitest';
import { buildGridPixels, containedMediaRect, findFrameIndexAt, GRID_OVERLAY_OPACITY, GRID_OVERLAY_THRESHOLD } from '../attentionGridOverlay';

const frames = [0, 1, 2, 3].map((t) => ({ t, v: [] }));

describe('findFrameIndexAt', () => {
    it('holds the latest keyframe at or before the playback time', () => {
        expect(findFrameIndexAt(frames, 0)).toBe(0);
        expect(findFrameIndexAt(frames, 1.99)).toBe(1);
        expect(findFrameIndexAt(frames, 2)).toBe(2);
        expect(findFrameIndexAt(frames, 99)).toBe(3);
    });

    it('uses the first keyframe before it starts', () => {
        expect(findFrameIndexAt([{ t: 0.5, v: [] }], 0)).toBe(0);
    });
});

describe('buildGridPixels', () => {
    const palette = new Uint8ClampedArray(256 * 4).map((_, index) => index % 4 === 0 ? index / 4 : 9);

    it('colors each cell from the palette entry of its value', () => {
        const pixels = buildGridPixels([200], palette);
        expect(Array.from(pixels.slice(0, 3))).toEqual([200, 9, 9]);
    });

    it('keeps low attention transparent and peaks at the overlay opacity', () => {
        const pixels = buildGridPixels([GRID_OVERLAY_THRESHOLD, 0, 255], palette);
        expect(pixels[3]).toBe(0);
        expect(pixels[7]).toBe(0);
        expect(pixels[11]).toBe(Math.round(GRID_OVERLAY_OPACITY * 255));
    });
});

describe('containedMediaRect', () => {
    it('pillarboxes media narrower than its box', () => {
        expect(containedMediaRect(800, 400, 400, 400)).toEqual({ left: 200, top: 0, width: 400, height: 400 });
    });

    it('letterboxes media wider than its box', () => {
        expect(containedMediaRect(400, 400, 1600, 800)).toEqual({ left: 0, top: 100, width: 400, height: 200 });
    });
});
