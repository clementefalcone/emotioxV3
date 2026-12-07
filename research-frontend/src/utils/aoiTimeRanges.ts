import type { AoiTimeRange } from '../types/attentionPrediction.types';

export const MIN_RANGE_S = 0.5;
export const NEW_RANGE_S = 2;

export const isAoiActiveAt = (ranges: AoiTimeRange[] | undefined, time: number): boolean =>
    ranges === undefined || ranges.some(range => time >= range.startTime && time <= range.endTime);

export const resolveAoiRanges = (ranges: AoiTimeRange[] | undefined, durationS: number): AoiTimeRange[] =>
    ranges ?? [{ startTime: 0, endTime: durationS }];

export const addAoiRange = (ranges: AoiTimeRange[], time: number, durationS: number): AoiTimeRange[] => {
    if (ranges.some(range => time >= range.startTime && time <= range.endTime)) return ranges;
    const nextStart = ranges.filter(range => range.startTime > time).reduce((min, range) => Math.min(min, range.startTime), durationS);
    const endTime = Math.min(time + NEW_RANGE_S, nextStart);
    if (endTime - time < MIN_RANGE_S) return ranges;
    return [...ranges, { startTime: time, endTime }].sort((a, b) => a.startTime - b.startTime);
};

export const moveAoiRangeEdge = (
    ranges: AoiTimeRange[],
    target: { index: number; edge: 'start' | 'end'; time: number },
    durationS: number,
): AoiTimeRange[] => {
    const range = ranges[target.index];
    const lowerBound = target.index > 0 ? ranges[target.index - 1].endTime : 0;
    const upperBound = target.index < ranges.length - 1 ? ranges[target.index + 1].startTime : durationS;
    const moved = target.edge === 'start'
        ? { ...range, startTime: Math.max(lowerBound, Math.min(range.endTime - MIN_RANGE_S, target.time)) }
        : { ...range, endTime: Math.min(upperBound, Math.max(range.startTime + MIN_RANGE_S, target.time)) };
    return ranges.map((current, index) => index === target.index ? moved : current);
};

export const removeAoiRange = (ranges: AoiTimeRange[], index: number): AoiTimeRange[] =>
    ranges.filter((_, current) => current !== index);
