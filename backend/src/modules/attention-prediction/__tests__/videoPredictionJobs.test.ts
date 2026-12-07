import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { broadcastProgress, findProcessingJobId, registerJob, removeJob } from '../video-prediction-jobs';

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('ok')));
});

afterEach(async () => {
    await vi.advanceTimersByTimeAsync(60_000);
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('findProcessingJobId', () => {
    it('reports a running job until it reaches a terminal event', () => {
        expect(findProcessingJobId()).toBeUndefined();
        registerJob('job-a', 'research-1', 0);
        expect(findProcessingJobId()).toBe('job-a');
        broadcastProgress('job-a', { type: 'error', totalFrames: 0, error: 'killed' });
        expect(findProcessingJobId()).toBeUndefined();
        removeJob('job-a');
    });
});

describe('keep-alive while a job runs', () => {
    it('pings the health endpoint every minute and stops after the job ends', async () => {
        const fetchMock = vi.mocked(fetch);

        registerJob('job-b', 'research-1', 0);
        await vi.advanceTimersByTimeAsync(120_000);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/health$/);

        broadcastProgress('job-b', { type: 'complete', totalFrames: 0 });
        await vi.advanceTimersByTimeAsync(180_000);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        removeJob('job-b');
    });
});
