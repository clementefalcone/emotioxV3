import type { AttentionGrid } from './videoAttentionGrid';

export const SALIENT_THRESHOLD = 128;

export interface AttentionSpread {
    t: number;
    areaPercent: number;
    regionCount: number;
}

const NEIGHBOR_OFFSETS = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;

const countRegions = (salient: ReadonlyArray<boolean>, gridSize: number): number => {
    const visited = new Array<boolean>(salient.length).fill(false);
    let regionCount = 0;
    salient.forEach((isSalient, start) => {
        if (!isSalient || visited[start]) return;
        regionCount += 1;
        const pending = [start];
        visited[start] = true;
        while (pending.length > 0) {
            const cell = pending.pop() as number;
            const row = Math.floor(cell / gridSize);
            const column = cell % gridSize;
            NEIGHBOR_OFFSETS.forEach(([rowOffset, columnOffset]) => {
                const nextRow = row + rowOffset;
                const nextColumn = column + columnOffset;
                if (nextRow < 0 || nextRow >= gridSize || nextColumn < 0 || nextColumn >= gridSize) return;
                const next = nextRow * gridSize + nextColumn;
                if (!salient[next] || visited[next]) return;
                visited[next] = true;
                pending.push(next);
            });
        }
    });
    return regionCount;
};

export const measureAttentionSpread = (values: ReadonlyArray<number>, gridSize: number): Omit<AttentionSpread, 't'> => {
    const salient = values.map(value => value >= SALIENT_THRESHOLD);
    const salientCount = salient.filter(Boolean).length;
    return {
        areaPercent: Math.round((salientCount / values.length) * 1000) / 10,
        regionCount: countRegions(salient, gridSize),
    };
};

export const buildAttentionSpreadSegments = (grid: AttentionGrid, segmentCount: number): Array<{ startS: number; endS: number; regionCount: number; areaPercent: number }> => {
    const segmentS = grid.durationS / segmentCount;
    return summarizeAttentionSpread(grid, segmentCount).map(({ t, regionCount, areaPercent }) => ({
        startS: Math.round((t - segmentS / 2) * 10) / 10,
        endS: Math.round((t + segmentS / 2) * 10) / 10,
        regionCount,
        areaPercent,
    }));
};

export const summarizeAttentionSpread = (grid: AttentionGrid, bucketCount: number): AttentionSpread[] => {
    const bucketSizeS = grid.durationS / bucketCount;
    const buckets = Array.from({ length: bucketCount }, () => ({ areaSum: 0, regionSum: 0, frameCount: 0 }));
    grid.frames.forEach((frame) => {
        const bucket = buckets[Math.min(bucketCount - 1, Math.floor(frame.t / bucketSizeS))];
        const spread = measureAttentionSpread(frame.v, grid.gridSize);
        bucket.areaSum += spread.areaPercent;
        bucket.regionSum += spread.regionCount;
        bucket.frameCount += 1;
    });
    return buckets.flatMap((bucket, index) => (bucket.frameCount === 0 ? [] : [{
        t: (index + 0.5) * bucketSizeS,
        areaPercent: Math.round((bucket.areaSum / bucket.frameCount) * 10) / 10,
        regionCount: Math.round((bucket.regionSum / bucket.frameCount) * 10) / 10,
    }]));
};
