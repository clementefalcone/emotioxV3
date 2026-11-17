import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { API_V1_CORS_HEADERS } from '../../api-v1-middleware';
import { isAuthError } from '../../utils/auth';
import { requireApiKey } from '../api-keys/api-keys.service';
import { generateEmotionSdk } from './emotion-sdk';
import {
    buildTimeline,
    computeMeanIntensity,
    computeVA,
    countEmotions,
    detectMicroExpressions,
    isEmotionSample,
    mostFrequent,
    toPercentages,
    type EmotionSample,
} from '../analytics/emotion-metrics';

export const MAX_SAMPLES_PER_REQUEST = 10_000;

const respond = (statusCode: number, body: unknown): APIGatewayProxyResult => ({
    statusCode,
    headers: { ...API_V1_CORS_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
});

const parseSamples = (rawBody: string | null): EmotionSample[] | string => {
    let body: unknown;
    try {
        body = JSON.parse(rawBody || '{}');
    } catch {
        return 'Body must be valid JSON';
    }
    const samples = (body as { samples?: unknown }).samples;
    if (!Array.isArray(samples) || samples.length === 0) return 'Field "samples" must be a non-empty array';
    if (samples.length > MAX_SAMPLES_PER_REQUEST) return `Field "samples" has ${samples.length} items, max ${MAX_SAMPLES_PER_REQUEST}`;
    const invalidIndex = samples.findIndex((sample) => !isEmotionSample(sample));
    if (invalidIndex >= 0) {
        return `samples[${invalidIndex}] is invalid: needs emotion (joy|sadness|surprise|anger|disgust|fear|neutral), numeric confidence and timestamp, numeric actionUnits/expressions if present`;
    }
    return samples as EmotionSample[];
};

export const analyzeEmotionSamples = (samples: EmotionSample[]) => {
    const sorted = [...samples].sort((a, b) => a.timestamp - b.timestamp);
    const counts = countEmotions(sorted);
    return {
        totalSamples: sorted.length,
        dominantEmotion: mostFrequent(counts),
        distribution: toPercentages(counts, sorted.length),
        meanIntensity: computeMeanIntensity(sorted),
        avgConfidence: sorted.reduce((sum, sample) => sum + sample.confidence, 0) / sorted.length,
        valenceArousal: computeVA(sorted),
        microExpressions: detectMicroExpressions(sorted),
        timeline: buildTimeline(sorted),
    };
};

const serveSdk = (): APIGatewayProxyResult => ({
    statusCode: 200,
    headers: {
        ...API_V1_CORS_HEADERS,
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
    },
    body: generateEmotionSdk({ apiBaseUrl: process.env.API_BASE_URL || 'https://emotio.cx/api', maxSamples: MAX_SAMPLES_PER_REQUEST }),
});

export const handleEmotionApiRoutes = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
    if (event.path === '/v1/sdk/emotions.js' && event.httpMethod === 'GET') return serveSdk();
    if (event.path !== '/v1/emotions/analyze' || event.httpMethod !== 'POST') {
        return respond(404, { message: `Route ${event.httpMethod} ${event.path} not found` });
    }

    let principal;
    try {
        principal = await requireApiKey(event);
    } catch (err: unknown) {
        if (isAuthError(err)) return respond(401, { message: err.message });
        throw err;
    }

    const samples = parseSamples(event.body);
    if (typeof samples === 'string') return respond(400, { message: samples });

    console.info(JSON.stringify({ event: 'emotion_api_analyze', enterpriseId: principal.enterpriseId, apiKeyId: principal.apiKeyId, sampleCount: samples.length }));
    return respond(200, analyzeEmotionSamples(samples));
};
