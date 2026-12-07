import { describe, expect, it } from 'vitest';
import { addAoiRange, isAoiActiveAt, moveAoiRangeEdge, removeAoiRange, resolveAoiRanges } from '../aoiTimeRanges';

const ranges = [{ startTime: 0, endTime: 2 }, { startTime: 10, endTime: 15 }];

describe('aoiTimeRanges', () => {
    it('treats an AOI without ranges as active for the whole video', () => {
        expect(isAoiActiveAt(undefined, 99)).toBe(true);
        expect(resolveAoiRanges(undefined, 30)).toEqual([{ startTime: 0, endTime: 30 }]);
    });

    it('shows an AOI only inside its ranges', () => {
        expect(isAoiActiveAt(ranges, 1)).toBe(true);
        expect(isAoiActiveAt(ranges, 5)).toBe(false);
        expect(isAoiActiveAt(ranges, 12)).toBe(true);
        expect(isAoiActiveAt([], 1)).toBe(false);
    });

    it('adds a 2s range that stops before the next one', () => {
        expect(addAoiRange(ranges, 5, 30)).toEqual([...ranges.slice(0, 1), { startTime: 5, endTime: 7 }, ranges[1]]);
        expect(addAoiRange(ranges, 9, 30)[1]).toEqual({ startTime: 9, endTime: 10 });
    });

    it('ignores adds inside an existing range or without room', () => {
        expect(addAoiRange(ranges, 1, 30)).toBe(ranges);
        expect(addAoiRange(ranges, 9.8, 30)).toBe(ranges);
    });

    it('clamps edges against neighbours, the video and the minimum length', () => {
        expect(moveAoiRangeEdge(ranges, { index: 0, edge: 'end', time: 12 }, 30)[0]).toEqual({ startTime: 0, endTime: 10 });
        expect(moveAoiRangeEdge(ranges, { index: 1, edge: 'start', time: 1 }, 30)[1]).toEqual({ startTime: 2, endTime: 15 });
        expect(moveAoiRangeEdge(ranges, { index: 1, edge: 'end', time: 40 }, 30)[1]).toEqual({ startTime: 10, endTime: 30 });
        expect(moveAoiRangeEdge(ranges, { index: 1, edge: 'start', time: 15 }, 30)[1]).toEqual({ startTime: 14.5, endTime: 15 });
    });

    it('removes one range', () => {
        expect(removeAoiRange(ranges, 0)).toEqual([ranges[1]]);
    });
});
