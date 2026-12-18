import { buildProjectionGrid, projectEmotionInBox, scoreRealEmotion, toneForScore } from '../emotionalProjection';

const wholeImage = { x: 0, y: 0, width: 100, height: 100 };

const spreadPoints = Array.from({ length: 400 }, (_, index) => ({ x: (index % 20) * 5 + 2.5, y: Math.floor(index / 20) * 5 + 2.5, value: 1 }));

describe('projectEmotionInBox', () => {
    it('projects a calm tone when saliency is spread across the zone', () => {
        const score = projectEmotionInBox(buildProjectionGrid(spreadPoints), wholeImage);
        expect(score).toBeGreaterThan(80);
        expect(toneForScore(score ?? 0).label).toBe('Agradable y calma');
    });

    it('projects an intense tone when one hotspot dominates the zone', () => {
        const score = projectEmotionInBox(buildProjectionGrid([{ x: 50, y: 50, value: 1 }]), wholeImage);
        expect(score).toBeLessThan(-80);
        expect(toneForScore(score ?? 0).label).toBe('Intensa y activadora');
    });

    it('returns null when the zone has no saliency', () => {
        expect(projectEmotionInBox(buildProjectionGrid([]), wholeImage)).toBeNull();
    });
});

describe('scoreRealEmotion', () => {
    it('scores joy against negative emotions and ignores surprise and neutral', () => {
        expect(scoreRealEmotion({ joy: 30, anger: 10, surprise: 20, neutral: 40 })).toBe(50);
    });

    it('returns null without polarized emotions', () => {
        expect(scoreRealEmotion({ neutral: 100 })).toBeNull();
        expect(scoreRealEmotion(undefined)).toBeNull();
    });
});
