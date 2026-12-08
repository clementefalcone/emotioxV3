import { describe, expect, it } from 'vitest';
import {
    formatAttentionSpreadForPrompt,
    formatManualAoisForPrompt,
    parseAttentionSpread,
    parseManualAois,
    sanitizeVideoAttention,
    selectAttentionMoments,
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

    it('frames attention spread as a hypothesis and fixes the moments it must describe', () => {
        const block = formatAttentionSpreadForPrompt(
            [{ startS: 0, endS: 20, regionCount: 4.6, areaPercent: 3.9 }],
            [{ startS: 0, endS: 20, regionCount: 4.6, areaPercent: 3.9, pattern: 'distributed' }],
        );
        expect(block).toContain('0.0–20.0s: 4.6 salient regions, 3.9% of the frame salient');
        expect(block).toContain('never as a measured emotion');
        expect(block).toContain('Moment 1: 0.0–20.0s, attention distributed (4.6 salient regions)');
        expect(block).toContain('describe each moment only from its own frame');
        expect(block).toContain('do not reclassify them');
    });

    it('asks for no videoAttention block when no moments were selected', () => {
        expect(formatAttentionSpreadForPrompt([{ startS: 0, endS: 20, regionCount: 1, areaPercent: 1 }], [])).not.toContain('"videoAttention"');
    });
});

const segment = (startS: number, regionCount: number) => ({ startS, endS: startS + 20, regionCount, areaPercent: 2 });

describe('selectAttentionMoments', () => {
    it('picks the two lowest and two highest region counts in time order', () => {
        const moments = selectAttentionMoments([segment(0, 4.6), segment(20, 1.2), segment(40, 6), segment(60, 2.5), segment(80, 1.6), segment(100, 4.9)]);
        expect(moments.map((m) => [m.startS, m.pattern])).toEqual([
            [20, 'concentrated'], [40, 'distributed'], [80, 'concentrated'], [100, 'distributed'],
        ]);
    });

    it('never labels a segment distributed when it is not above the concentrated ones', () => {
        const moments = selectAttentionMoments([segment(0, 2), segment(20, 2), segment(40, 2)]);
        expect(moments.every((m) => m.pattern === 'concentrated')).toBe(true);
    });
});

describe('sanitizeVideoAttention', () => {
    const moments = [
        { ...segment(20, 1.2), pattern: 'concentrated' as const },
        { ...segment(40, 6), pattern: 'distributed' as const },
    ];

    it('takes timing and pattern from the data and only the interpretation from the AI', () => {
        const result = sanitizeVideoAttention({
            summary: '  La atención se concentra en el título.  ',
            moments: [
                { moment: 2, interpretation: 'Tres opciones compiten.', pattern: 'concentrated', startS: 999 },
                { moment: 1, interpretation: 'Un solo título.' },
                { moment: 7, interpretation: 'Inventado' },
            ],
        }, moments);
        expect(result).toEqual({
            summary: 'La atención se concentra en el título.',
            moments: [
                { startS: 20, endS: 40, pattern: 'concentrated', interpretation: 'Un solo título.' },
                { startS: 40, endS: 60, pattern: 'distributed', interpretation: 'Tres opciones compiten.' },
            ],
        });
    });

    it('drops the block without a summary or without selected moments', () => {
        expect(sanitizeVideoAttention({ moments: [] }, moments)).toBeUndefined();
        expect(sanitizeVideoAttention({ summary: 'x', moments: [] }, [])).toBeUndefined();
    });
});
