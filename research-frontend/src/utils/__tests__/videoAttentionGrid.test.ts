import { describe, expect, it } from 'vitest';
import { buildHalvingSteps, buildKeyframeTimes, DINO_INPUT_SIZE, toAttentionBytes, toDinoInput } from '../videoAttentionGrid';

describe('toDinoInput', () => {
    it('lays out channels planar and applies ImageNet normalization', () => {
        const pixelCount = DINO_INPUT_SIZE * DINO_INPUT_SIZE;
        const rgba = new Uint8ClampedArray(pixelCount * 4);
        rgba.set([255, 0, 128, 255], 0);

        const input = toDinoInput(rgba);

        expect(input).toHaveLength(3 * pixelCount);
        expect(input[0]).toBeCloseTo((1 - 0.485) / 0.229, 5);
        expect(input[pixelCount]).toBeCloseTo((0 - 0.456) / 0.224, 5);
        expect(input[2 * pixelCount]).toBeCloseTo((128 / 255 - 0.406) / 0.225, 5);
    });
});

describe('toAttentionBytes', () => {
    it('min-max scales each frame to 0-255 integers', () => {
        expect(toAttentionBytes(new Float32Array([-2, 0, 2]))).toEqual([0, 128, 255]);
    });

    it('maps a flat frame to zeros instead of NaN', () => {
        expect(toAttentionBytes(new Float32Array([3, 3, 3]))).toEqual([0, 0, 0]);
    });
});

describe('buildKeyframeTimes', () => {
    it('steps by interval and never reaches the video end', () => {
        expect(buildKeyframeTimes(3, 1)).toEqual([0, 1, 2]);
        expect(buildKeyframeTimes(2.5, 1)).toEqual([0, 1, 2]);
    });

    it('keeps sub-second intervals free of float drift', () => {
        expect(buildKeyframeTimes(1, 0.1)).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]);
    });
});

describe('buildHalvingSteps', () => {
    it('halves until within 2x of the model input so bilinear never skips pixels', () => {
        expect(buildHalvingSteps(1920, 1080)).toEqual([[960, 540], [480, 270], [240, 224], [224, 224]]);
    });

    it('draws small sources straight to the model input', () => {
        expect(buildHalvingSteps(320, 240)).toEqual([[224, 224]]);
    });
});
