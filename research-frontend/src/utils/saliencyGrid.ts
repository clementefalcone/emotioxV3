export interface PercentPoint {
    x: number;
    y: number;
    value: number;
}

export interface PercentBox {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface SaliencyGrid {
    size: number;
    cells: Float64Array;
}

export const cellCenterPercent = (index: number, size: number): number => ((index + 0.5) / size) * 100;

export const isInsideBox = (point: { x: number; y: number }, box: PercentBox): boolean =>
    point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height;

export const buildSaliencyGrid = (points: PercentPoint[], size: number, sigmaPercent: number): SaliencyGrid => {
    const cells = new Float64Array(size * size);
    const twoSigmaSquared = 2 * sigmaPercent ** 2;
    for (const point of points) {
        for (let row = 0; row < size; row++) {
            const dy = cellCenterPercent(row, size) - point.y;
            for (let col = 0; col < size; col++) {
                const dx = cellCenterPercent(col, size) - point.x;
                cells[row * size + col] += point.value * Math.exp(-(dx * dx + dy * dy) / twoSigmaSquared);
            }
        }
    }
    const total = cells.reduce((sum, cell) => sum + cell, 0);
    return { size, cells: total > 0 ? cells.map(cell => cell / total) : cells };
};

export const cellsInsideBox = (grid: SaliencyGrid, box: PercentBox): number[] => {
    const values: number[] = [];
    for (let row = 0; row < grid.size; row++) {
        for (let col = 0; col < grid.size; col++) {
            const center = { x: cellCenterPercent(col, grid.size), y: cellCenterPercent(row, grid.size) };
            if (isInsideBox(center, box)) values.push(grid.cells[row * grid.size + col]);
        }
    }
    return values;
};
