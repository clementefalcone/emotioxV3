import fs from 'fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { APIGatewayProxyEvent } from 'aws-lambda';

vi.mock('../../../config/database', () => ({ default: { query: vi.fn() } }));
vi.mock('../../../utils/auth.local', async (importOriginal) => ({ ...(await importOriginal<object>()), requireAuth: vi.fn() }));
vi.mock('../../research/research-access', () => ({
    canAccessResearch: vi.fn(),
    researchAccessFor: () => 'write',
    researchNotFound: vi.fn(),
}));
vi.mock('../ai-analysis.service', () => ({
    analyzeAttentionWithAI: vi.fn(),
    generateHybridSaliency: vi.fn(),
    parseManualAois: () => [],
    parseAttentionSpread: () => [],
    selectAttentionMoments: () => [],
}));
vi.mock('../video-prediction.service', () => ({ predictVideoFrames: vi.fn(), predictVideoFramesTased: vi.fn(), renderVideoHeatmap: vi.fn(), extractVideoFrame: vi.fn(), removeHeatmapVideoFiles: vi.fn() }));

import { handleAttentionPredictionRoutes } from '../attention-prediction.controller';
import { analyzeAttentionWithAI } from '../ai-analysis.service';
import { extractVideoFrame } from '../video-prediction.service';
import { requireAuth } from '../../../utils/auth.local';
import { canAccessResearch } from '../../research/research-access';
import pool from '../../../config/database';

const jpegDataUrl = (marker: number): string => `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, marker]).toString('base64')}`;

const analyze = (body: unknown) =>
    handleAttentionPredictionRoutes({
        httpMethod: 'POST',
        path: '/attention-prediction/research/r1/analyze/local1',
        headers: {},
        body: JSON.stringify(body),
    } as unknown as APIGatewayProxyEvent);

describe('POST /attention-prediction/research/:id/analyze/:mediaId for a local video', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(requireAuth).mockResolvedValue({ sub: 's1', role: 'researcher' } as never);
        vi.mocked(canAccessResearch).mockResolvedValue(true);
        vi.mocked(pool.query).mockResolvedValue({
            rows: [{ config: JSON.stringify({ stimuli: [{ mediaId: 'local1', name: 'long.mp4', isVideo: true, isLocalVideo: true, attentionGridMeta: { durationS: 40, intervalS: 1, frameCount: 40 } }] }) }],
        } as never);
    });

    it('analyzes the browser frame nearest the video midpoint without touching media files', async () => {
        const sentImages: number[][] = [];
        vi.mocked(analyzeAttentionWithAI).mockImplementation(async (imagePath) => {
            sentImages.push([...fs.readFileSync(imagePath)]);
            return {} as never;
        });

        const response = await analyze({ videoFrames: [{ timeS: 5, image: jpegDataUrl(1) }, { timeS: 20, image: jpegDataUrl(2) }] });

        expect(response.statusCode).toBe(202);
        await vi.waitFor(() => expect(sentImages).toEqual([[0xff, 0xd8, 0xff, 2]]));
        expect(extractVideoFrame).not.toHaveBeenCalled();
    });

    it('rejects invalid frames before marking the analysis as processing', async () => {
        const response = await analyze({ videoFrames: [{ timeS: 0, image: 'data:image/png;base64,AAAA' }] });

        expect(response.statusCode).toBe(400);
        expect(response.body).toContain('videoFrames[0].image');
        expect(vi.mocked(pool.query).mock.calls.some(([sql]) => String(sql).startsWith('UPDATE'))).toBe(false);
    });
});
