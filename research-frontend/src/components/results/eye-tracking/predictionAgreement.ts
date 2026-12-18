import { buildSaliencyGrid, isInsideBox, type PercentBox, type PercentPoint } from '../../../utils/saliencyGrid';

export type { PercentPoint } from '../../../utils/saliencyGrid';

export interface PredictionAgreement {
    correlation: number;
    nss: number;
    klDivergence: number;
}

const GRID_SIZE = 32;
const KERNEL_SIGMA_PERCENT = 5;
const KL_EPSILON = 1e-7;

const cellIndexOf = (percent: number): number =>
    Math.min(GRID_SIZE - 1, Math.max(0, Math.floor((percent / 100) * GRID_SIZE)));

export const buildAttentionGrid = (points: PercentPoint[]): Float64Array =>
    buildSaliencyGrid(points, GRID_SIZE, KERNEL_SIGMA_PERCENT).cells;

const meanOf = (grid: Float64Array): number => grid.reduce((sum, cell) => sum + cell, 0) / grid.length;

const standardDeviationOf = (grid: Float64Array, mean: number): number =>
    Math.sqrt(grid.reduce((sum, cell) => sum + (cell - mean) ** 2, 0) / grid.length);

const pearsonCorrelation = (left: Float64Array, right: Float64Array): number => {
    const leftMean = meanOf(left);
    const rightMean = meanOf(right);
    const spread = standardDeviationOf(left, leftMean) * standardDeviationOf(right, rightMean);
    if (spread === 0) return 0;
    const covariance = left.reduce((sum, cell, index) => sum + (cell - leftMean) * (right[index] - rightMean), 0) / left.length;
    return covariance / spread;
};

const normalizedScanpathSaliency = (predicted: Float64Array, fixations: PercentPoint[]): number => {
    const mean = meanOf(predicted);
    const deviation = standardDeviationOf(predicted, mean);
    if (deviation === 0 || fixations.length === 0) return 0;
    const scores = fixations.map(fixation => (predicted[cellIndexOf(fixation.y) * GRID_SIZE + cellIndexOf(fixation.x)] - mean) / deviation);
    return scores.reduce((sum, score) => sum + score, 0) / scores.length;
};

const klDivergence = (real: Float64Array, predicted: Float64Array): number =>
    real.reduce((sum, cell, index) => sum + cell * Math.log(KL_EPSILON + cell / (predicted[index] + KL_EPSILON)), 0);

export const comparePredictionWithGaze = (predicted: PercentPoint[], fixations: PercentPoint[]): PredictionAgreement => {
    const predictedGrid = buildAttentionGrid(predicted);
    const realGrid = buildAttentionGrid(fixations);
    return {
        correlation: pearsonCorrelation(predictedGrid, realGrid),
        nss: normalizedScanpathSaliency(predictedGrid, fixations),
        klDivergence: klDivergence(realGrid, predictedGrid),
    };
};

export const sharePercentInBox = (points: PercentPoint[], box: PercentBox): number => {
    const total = points.reduce((sum, point) => sum + point.value, 0);
    if (total <= 0) return 0;
    const inside = points.filter(point => isInsideBox(point, box)).reduce((sum, point) => sum + point.value, 0);
    return Math.round((inside / total) * 100);
};
