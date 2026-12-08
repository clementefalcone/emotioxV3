import { describe, expect, it } from 'vitest';
import { isPredictionRunning } from '../attentionPrediction.utils';

describe('isPredictionRunning', () => {
    it('is false when no prediction was ever started', () => {
        expect(isPredictionRunning({ processedAt: '2026-12-08T01:00:00Z' })).toBe(false);
    });

    it('is true while the latest start has no result or error after it', () => {
        expect(isPredictionRunning({ predictionStartedAt: '2026-12-08T02:00:00Z', processedAt: '2026-12-08T01:00:00Z' })).toBe(true);
        expect(isPredictionRunning({ predictionStartedAt: '2026-12-08T02:00:00Z' })).toBe(true);
    });

    it('is false once a result or an error arrives after the start', () => {
        expect(isPredictionRunning({ predictionStartedAt: '2026-12-08T02:00:00Z', processedAt: '2026-12-08T03:00:00Z' })).toBe(false);
        expect(isPredictionRunning({ predictionStartedAt: '2026-12-08T02:00:00Z', predictionErrorAt: '2026-12-08T02:30:00Z' })).toBe(false);
    });
});
