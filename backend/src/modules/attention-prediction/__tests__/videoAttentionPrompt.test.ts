import { describe, expect, it } from 'vitest';
import {
    formatAttentionSpreadForPrompt,
    formatManualAoisForPrompt,
    parseAttentionSpread,
    parseManualAois,
    sanitizeVideoAttention,
} from '../ai-analysis.service';

describe('parseManualAois with video timing', () => {
    it('keeps valid time ranges and clamps the attention share', () => {
        const [aoi] = parseManualAois([{
            label: 'Title', x: 10, y: 10, width: 50, height: 20,
            timeRanges: [{ startTime: 0, endTime: 11.7 }, { startTime: 5, endTime: 2 }, { startTime: 'x', endTime: 3 }],
            attentionPercent: 140,
        }]);
        expect(aoi.timeRanges).toEqual([{ startTime: 0, endTime: 11.7 }]);
        expect(aoi.attentionPercent).toBe(100);
    });

    it('omits timing for image AOIs', () => {
        const [aoi] = parseManualAois([{ label: 'Logo', x: 1, y: 1, width: 5, height: 5 }]);
        expect(aoi).not.toHaveProperty('timeRanges');
        expect(aoi).not.toHaveProperty('attentionPercent');
    });
});

describe('parseAttentionSpread', () => {
    it('drops malformed segments, clamps values and caps the list', () => {
        const segments = parseAttentionSpread([
            { startS: 0, endS: 10, regionCount: -1, areaPercent: 150 },
            { startS: 'a', endS: 10, regionCount: 1, areaPercent: 1 },
            ...Array.from({ length: 30 }, (_, i) => ({ startS: i, endS: i + 1, regionCount: 2, areaPercent: 3 })),
        ]);
        expect(segments[0]).toEqual({ startS: 0, endS: 10, regionCount: 0, areaPercent: 100 });
        expect(segments).toHaveLength(24);
    });

    it('returns an empty list for non-array input', () => {
        expect(parseAttentionSpread(undefined)).toEqual([]);
    });
});

describe('video attention prompt blocks', () => {
    it('describes when each AOI is on screen and its share', () => {
        const block = formatManualAoisForPrompt([{ label: 'Title', x: 10, y: 10, width: 50, height: 20, timeRanges: [{ startTime: 0, endTime: 11.7 }], attentionPercent: 6.5 }]);
        expect(block).toContain('on screen 0.0–11.7s');
        expect(block).toContain('predicted attention share while on screen 6.5%');
    });

    it('frames attention spread as a hypothesis, not a measured emotion', () => {
        const block = formatAttentionSpreadForPrompt([{ startS: 0, endS: 20, regionCount: 4.6, areaPercent: 3.9 }]);
        expect(block).toContain('0.0–20.0s: 4.6 salient regions, 3.9% of the frame salient');
        expect(block).toContain('never as a measured emotion');
        expect(block).toContain('"videoAttention"');
    });
});

describe('sanitizeVideoAttention', () => {
    it('keeps valid moments and drops unknown patterns or malformed entries', () => {
        const result = sanitizeVideoAttention({
            summary: '  La atención se concentra al inicio.  ',
            moments: [
                { startS: 0, endS: 19.6, pattern: 'concentrated', interpretation: 'Título dominante' },
                { startS: 20, endS: 40, pattern: 'excited', interpretation: 'x' },
                { startS: 'a', endS: 40, pattern: 'distributed', interpretation: 'x' },
            ],
        });
        expect(result).toEqual({
            summary: 'La atención se concentra al inicio.',
            moments: [{ startS: 0, endS: 19.6, pattern: 'concentrated', interpretation: 'Título dominante' }],
        });
    });

    it('drops the block when the summary is missing', () => {
        expect(sanitizeVideoAttention({ moments: [] })).toBeUndefined();
        expect(sanitizeVideoAttention(undefined)).toBeUndefined();
    });
});
