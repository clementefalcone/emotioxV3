import { describe, expect, it } from 'vitest';
import { normalizeManualAois } from '../attentionPrediction.utils';

describe('normalizeManualAois', () => {
    it('keeps saved video time ranges', () => {
        const [aoi] = normalizeManualAois([{ id: 'a', label: 'Logo', x: 10, y: 10, width: 20, height: 20, timeRanges: [{ startTime: 0, endTime: 2 }] }]);
        expect(aoi.timeRanges).toEqual([{ startTime: 0, endTime: 2 }]);
    });

    it('leaves AOIs without ranges active for the whole video', () => {
        const [aoi] = normalizeManualAois([{ id: 'a', label: 'Logo', x: 10, y: 10, width: 20, height: 20 }]);
        expect(aoi.timeRanges).toBeUndefined();
    });
});
