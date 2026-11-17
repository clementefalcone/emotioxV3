import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { APIGatewayProxyEvent } from 'aws-lambda';

vi.mock('../../api-keys/api-keys.service', () => ({ requireApiKey: vi.fn() }));

import { handleEmotionApiRoutes, MAX_SAMPLES_PER_REQUEST } from '../emotion-api.controller';
import { requireApiKey } from '../../api-keys/api-keys.service';
import { AuthError } from '../../../utils/auth';

const analyze = (body: unknown) => handleEmotionApiRoutes({
    httpMethod: 'POST',
    path: '/v1/emotions/analyze',
    headers: { 'x-api-key': 'emx_test' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
} as unknown as APIGatewayProxyEvent);

const sample = (timestamp: number, emotion: string, confidence = 0.9) => ({ timestamp, emotion, confidence });

beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.mocked(requireApiKey).mockResolvedValue({ apiKeyId: 'k1', enterpriseId: 'e1' });
});

describe('GET /v1/sdk/emotions.js', () => {
    it('serves the SDK as cacheable JavaScript without an API key', async () => {
        const response = await handleEmotionApiRoutes({ httpMethod: 'GET', path: '/v1/sdk/emotions.js', headers: {}, body: null } as unknown as APIGatewayProxyEvent);

        expect(response.statusCode).toBe(200);
        expect(response.headers?.['Content-Type']).toBe('application/javascript; charset=utf-8');
        expect(response.body).toContain('window.EmotioX=');
        expect(requireApiKey).not.toHaveBeenCalled();
    });
});

describe('POST /v1/emotions/analyze', () => {
    it('rejects a request without a valid API key with 401', async () => {
        vi.mocked(requireApiKey).mockRejectedValue(new AuthError('Missing x-api-key header', 'NO_TOKEN'));

        const response = await analyze({ samples: [sample(0, 'joy')] });

        expect(response.statusCode).toBe(401);
        expect(JSON.parse(response.body).message).toBe('Missing x-api-key header');
    });

    it('names the first invalid sample in a 400', async () => {
        const response = await analyze({ samples: [sample(0, 'joy'), { timestamp: 1, emotion: 'joy', confidence: 0.5, expressions: { joy: 'high' } }] });

        expect(response.statusCode).toBe(400);
        expect(JSON.parse(response.body).message).toMatch(/^samples\[1\] is invalid/);
    });

    it('rejects an empty or oversized batch with 400', async () => {
        const empty = await analyze({ samples: [] });
        const oversized = await analyze({ samples: Array.from({ length: MAX_SAMPLES_PER_REQUEST + 1 }, (_, index) => sample(index, 'joy')) });
        const notJson = await analyze('{');

        expect(empty.statusCode).toBe(400);
        expect(oversized.statusCode).toBe(400);
        expect(notJson.statusCode).toBe(400);
    });

    it('returns the aggregation with server-detected micro-expressions and open CORS', async () => {
        const samples = [
            ...Array.from({ length: 10 }, (_, index) => sample(index * 100, 'neutral')),
            sample(1000, 'fear', 0.8),
            sample(1100, 'fear', 0.9),
            sample(1300, 'neutral'),
            ...Array.from({ length: 10 }, (_, index) => sample(1400 + index * 100, 'neutral')),
        ].reverse();

        const response = await analyze({ samples });
        const result = JSON.parse(response.body);

        expect(response.statusCode).toBe(200);
        expect(response.headers?.['Access-Control-Allow-Origin']).toBe('*');
        expect(result).toMatchObject({ totalSamples: 23, dominantEmotion: 'neutral' });
        expect(result.distribution.fear).toBeCloseTo(8.7, 1);
        expect(result.valenceArousal.valence).toBeLessThan(0);
        expect(result.microExpressions).toEqual([
            { emotion: 'fear', durationMs: 100, startTimestamp: 1000, endTimestamp: 1100, peakConfidence: 0.9, category: 'brief' },
        ]);
        expect(result.timeline[0].timestamp).toBe(0);
    });
});
