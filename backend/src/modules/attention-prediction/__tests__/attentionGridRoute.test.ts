import fs from 'fs';
import path from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { APIGatewayProxyEvent } from 'aws-lambda';

const mediaDir = vi.hoisted(() => {
    const dir = `${process.env.TMPDIR ?? '/tmp'}/attention-grid-${process.pid}`;
    process.env.MEDIA_BASE_DIR = dir;
    return dir;
});

vi.mock('../../../config/database', () => ({ default: { query: vi.fn() } }));
vi.mock('../../../utils/auth.local', async (importOriginal) => ({ ...(await importOriginal<object>()), requireAuth: vi.fn() }));
vi.mock('../../research/research-access', () => ({
    canAccessResearch: vi.fn(),
    researchAccessFor: (httpMethod: string) => (httpMethod === 'GET' ? 'read' : 'write'),
    researchNotFound: vi.fn((researchId: string) => ({ statusCode: 404, body: `Research ${researchId} not found`, headers: {} })),
}));
vi.mock('../ai-analysis.service', () => ({ analyzeAttentionWithAI: vi.fn(), generateHybridSaliency: vi.fn(), parseManualAois: vi.fn(), parseAttentionSpread: vi.fn() }));
vi.mock('../video-prediction.service', () => ({ predictVideoFrames: vi.fn(), predictVideoFramesTased: vi.fn(), renderVideoHeatmap: vi.fn(), extractVideoFrame: vi.fn() }));

import { handleAttentionPredictionRoutes } from '../attention-prediction.controller';
import { requireAuth } from '../../../utils/auth.local';
import { canAccessResearch } from '../../research/research-access';
import { ATTENTION_GRID_CELLS } from '../attention-grid';
import pool from '../../../config/database';

const validGrid = {
    version: 'attention-grid-v1',
    durationS: 2,
    intervalS: 1,
    gridSize: 14,
    frames: [0, 1].map((t) => ({ t, v: new Array(ATTENTION_GRID_CELLS).fill(7) })),
};

const remove = (mediaId: string) =>
    handleAttentionPredictionRoutes({
        httpMethod: 'DELETE',
        path: `/attention-prediction/research/r1/video-attention/${mediaId}`,
        headers: {},
        body: null,
    } as unknown as APIGatewayProxyEvent);

const post = (mediaId: string, body: unknown) =>
    handleAttentionPredictionRoutes({
        httpMethod: 'POST',
        path: `/attention-prediction/research/r1/video-attention/${mediaId}`,
        headers: {},
        body: typeof body === 'string' ? body : JSON.stringify(body),
    } as unknown as APIGatewayProxyEvent);

describe('POST /attention-prediction/research/:id/video-attention/:mediaId', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        fs.rmSync(mediaDir, { recursive: true, force: true });
        vi.mocked(requireAuth).mockResolvedValue({ sub: 's1', role: 'researcher' } as never);
        vi.mocked(canAccessResearch).mockResolvedValue(true);
        vi.mocked(pool.query).mockResolvedValue({ rows: [{ config: JSON.stringify({ title: 'keep', stimuli: [{ mediaId: 'video1', name: 'a.mp4' }, { mediaId: 'img1' }] }) }] } as never);
    });

    it('stores the grid file and links it on the stimulus only', async () => {
        const res = await post('video1', validGrid);

        expect(res.statusCode).toBe(200);
        const stored = JSON.parse(fs.readFileSync(path.join(mediaDir, 'research/r1/attention-grid_video1.json'), 'utf-8'));
        expect(stored.frames).toHaveLength(2);

        const [, params] = vi.mocked(pool.query).mock.calls[1] as [string, unknown[]];
        const savedConfig = JSON.parse(params[0] as string);
        expect(savedConfig.title).toBe('keep');
        expect(savedConfig.stimuli[0]).toMatchObject({
            name: 'a.mp4',
            attentionGridPath: 'research/r1/attention-grid_video1.json',
            attentionGridMeta: { durationS: 2, intervalS: 1, frameCount: 2 },
        });
        expect(savedConfig.stimuli[0]).not.toHaveProperty('frames');
        expect(savedConfig.stimuli[1]).toEqual({ mediaId: 'img1' });
    });

    it('rejects an invalid grid with the failing field and writes nothing', async () => {
        const res = await post('video1', { ...validGrid, gridSize: 16 });

        expect(res.statusCode).toBe(400);
        expect(res.body).toContain('gridSize');
        expect(pool.query).not.toHaveBeenCalled();
        expect(fs.existsSync(mediaDir)).toBe(false);
    });

    it('rejects a body that is not JSON', async () => {
        const res = await post('video1', 'not json');

        expect(res.statusCode).toBe(400);
        expect(res.body).toContain('valid JSON');
    });

    it('answers 404 when the stimulus is not in the research', async () => {
        const res = await post('missing', validGrid);

        expect(res.statusCode).toBe(404);
        expect(res.body).toContain('Stimulus missing not found in research r1');
        expect(pool.query).toHaveBeenCalledTimes(1);
    });

    it('does not store grids on a study the user cannot edit', async () => {
        vi.mocked(canAccessResearch).mockResolvedValue(false);

        const res = await post('video1', validGrid);

        expect(res.statusCode).toBe(404);
        expect(canAccessResearch).toHaveBeenCalledWith('r1', 's1', 'write');
        expect(pool.query).not.toHaveBeenCalled();
    });

    it('deletes the stored grid file of a removed local video', async () => {
        await post('video1', validGrid);
        const gridFile = path.join(mediaDir, 'research/r1/attention-grid_video1.json');
        expect(fs.existsSync(gridFile)).toBe(true);

        const res = await remove('video1');

        expect(res.statusCode).toBe(200);
        expect(fs.existsSync(gridFile)).toBe(false);
    });

    it('treats deleting a grid that was never stored as done', async () => {
        const res = await remove('never-processed');

        expect(res.statusCode).toBe(200);
    });
});
