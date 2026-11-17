import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockQuery = vi.fn();
vi.mock('../../../config/database', () => ({
    default: { query: (...args: unknown[]) => mockQuery(...args) },
}));

import { getEmotionAnalysisResults } from '../emotion-analysis.analytics';

const responseRow = (participantId: string, value: unknown) => ({
    participant_id: participantId,
    module_id: 'module-1',
    module_name: 'Emotion Analysis',
    value: JSON.stringify(value),
});

beforeEach(() => {
    mockQuery.mockReset();
});

describe('getEmotionAnalysisResults', () => {
    it('aggregates samples per stimulus across participants', async () => {
        mockQuery.mockResolvedValueOnce({
            rows: [
                responseRow('p1', {
                    stimuli: [{
                        stimulusIndex: 0,
                        stimulusUrl: '/a.png',
                        emotionSamples: [
                            { timestamp: 0, emotion: 'joy', confidence: 0.9, actionUnits: { AU12: 0.8 } },
                            { timestamp: 400, emotion: 'joy', confidence: 0.7, actionUnits: { AU12: 0.6 } },
                            { timestamp: 1200, emotion: 'neutral', confidence: 0.5 },
                        ],
                        microExpressions: [{ emotion: 'fear', durationMs: 150, startTimestamp: 0, endTimestamp: 150, peakConfidence: 0.6, category: 'brief' }],
                    }],
                }),
                responseRow('p2', {
                    emotions: [{ timestamp: 100, emotion: 'anger', confidence: 0.8 }],
                    stimulusUrl: '/a.png',
                }),
            ],
        });

        const [module] = await getEmotionAnalysisResults('r1');
        const [stimulus] = module.stimuli;

        expect(module).toMatchObject({ moduleId: 'module-1', moduleName: 'Emotion Analysis', totalParticipants: 2, totalSamples: 4 });
        expect(stimulus).toMatchObject({
            stimulusIndex: 0,
            stimulusUrl: '/a.png',
            participantCount: 2,
            totalSamples: 4,
            dominantEmotion: 'joy',
            avgConfidence: 0.725,
            avgActionUnits: { AU12: 0.7 },
            microExpressions: { total: 1, briefCount: 1, microCount: 0, byEmotion: { fear: 1 } },
        });
        expect(stimulus.distribution).toEqual({ joy: 50, anger: 25, neutral: 25, sadness: 0, surprise: 0, disgust: 0, fear: 0 });
        expect(stimulus.timeline).toEqual([
            { timestamp: 0, emotion: 'joy', confidence: expect.closeTo(0.8, 6), actionUnits: { AU12: expect.closeTo(1.4 / 3, 6) } },
            { timestamp: 1000, emotion: 'neutral', confidence: 0.5, actionUnits: {} },
        ]);
    });

    it('drops samples with an unknown emotion label instead of counting them', async () => {
        mockQuery.mockResolvedValueOnce({
            rows: [responseRow('p1', {
                emotions: [
                    { timestamp: 0, emotion: 'joy', confidence: 0.9 },
                    { timestamp: 10, emotion: 'contempt', confidence: 0.9 },
                ],
            })],
        });

        const [module] = await getEmotionAnalysisResults('r1');

        expect(module.stimuli[0].totalSamples).toBe(1);
        expect(module.stimuli[0].distribution.joy).toBe(100);
    });
});
