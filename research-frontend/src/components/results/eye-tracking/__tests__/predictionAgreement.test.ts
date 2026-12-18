import { buildAttentionGrid, comparePredictionWithGaze, sharePercentInBox } from '../predictionAgreement';

const topLeft = [{ x: 20, y: 20, value: 1 }];
const bottomRight = [{ x: 80, y: 80, value: 1 }];

describe('comparePredictionWithGaze', () => {
    it('scores a prediction that matches the gaze above one that misses it', () => {
        const match = comparePredictionWithGaze(topLeft, topLeft);
        const miss = comparePredictionWithGaze(bottomRight, topLeft);
        expect(match.correlation).toBeCloseTo(1, 5);
        expect(miss.correlation).toBeLessThan(0);
        expect(match.nss).toBeGreaterThan(1);
        expect(miss.nss).toBeLessThan(0);
        expect(match.klDivergence).toBeLessThan(0.01);
        expect(miss.klDivergence).toBeGreaterThan(match.klDivergence);
    });
});

describe('buildAttentionGrid', () => {
    it('sums to one when there is attention', () => {
        expect(buildAttentionGrid(topLeft).reduce((sum, cell) => sum + cell, 0)).toBeCloseTo(1, 10);
    });
});

describe('sharePercentInBox', () => {
    it('returns the weighted share of points inside the box', () => {
        const points = [{ x: 10, y: 10, value: 3 }, { x: 90, y: 90, value: 1 }];
        expect(sharePercentInBox(points, { x: 0, y: 0, width: 50, height: 50 })).toBe(75);
    });
});
