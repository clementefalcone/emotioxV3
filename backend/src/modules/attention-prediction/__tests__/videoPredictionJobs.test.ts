import { describe, expect, it } from 'vitest';
import { broadcastProgress, findProcessingJobId, registerJob, removeJob } from '../video-prediction-jobs';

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
