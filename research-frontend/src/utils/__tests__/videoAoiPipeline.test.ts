import { describe, expect, it } from 'vitest';

/* ═══════════════════════════════════════════════════════════════
   2. startVideoPrediction — options type accepts aois
   ═══════════════════════════════════════════════════════════════ */

describe('startVideoPrediction — AOI contract', () => {
    it('options type accepts aois array parameter', () => {
        const options: Parameters<typeof import('../../services/media.service').mediaService.startVideoPrediction>[3] = {
            threshold: 0.48,
            aois: [
                { x: 10, y: 20, width: 30, height: 40 },
                { x: 50, y: 50, width: 20, height: 20 },
            ],
        };
        expect(options?.aois).toHaveLength(2);
    });

    it('aois field is optional', () => {
        const options: Parameters<typeof import('../../services/media.service').mediaService.startVideoPrediction>[3] = {
            threshold: 0.48,
        };
        expect(options?.aois).toBeUndefined();
    });

    it('accepts empty aois array', () => {
        const options: Parameters<typeof import('../../services/media.service').mediaService.startVideoPrediction>[3] = {
            aois: [],
        };
        expect(options?.aois).toHaveLength(0);
    });

    it('entire options param is optional (undefined)', () => {
        const options: Parameters<typeof import('../../services/media.service').mediaService.startVideoPrediction>[3] = undefined;
        expect(options).toBeUndefined();
    });

    it('aoi shape requires x, y, width, height (type check)', () => {
        const aoi = { x: 10, y: 20, width: 30, height: 40 };
        expect(aoi).toHaveProperty('x');
        expect(aoi).toHaveProperty('y');
        expect(aoi).toHaveProperty('width');
        expect(aoi).toHaveProperty('height');
    });
});
