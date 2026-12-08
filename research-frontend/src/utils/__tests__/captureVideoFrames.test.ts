import { afterEach, describe, expect, it, vi } from 'vitest';
import { captureVideoFrames } from '../captureVideoFrames';

const createFakeVideo = (): HTMLVideoElement => {
    const video = document.createElement('video');
    let currentTime = 0;
    Object.defineProperty(video, 'videoWidth', { value: 1920 });
    Object.defineProperty(video, 'videoHeight', { value: 1080 });
    Object.defineProperty(video, 'src', { set: () => queueMicrotask(() => video.dispatchEvent(new Event('loadedmetadata'))) });
    Object.defineProperty(video, 'currentTime', {
        get: () => currentTime,
        set: (timeS: number) => {
            currentTime = timeS;
            queueMicrotask(() => video.dispatchEvent(new Event('seeked')));
        },
    });
    video.load = vi.fn();
    return video;
};

describe('captureVideoFrames', () => {
    afterEach(() => vi.restoreAllMocks());

    it('captures a downscaled JPEG at each requested time', async () => {
        const video = createFakeVideo();
        const canvas = document.createElement('canvas');
        const drawImage = vi.fn();
        vi.spyOn(canvas, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
        vi.spyOn(canvas, 'toDataURL').mockImplementation(() => `data:image/jpeg;base64,t${video.currentTime}`);
        const createElement = document.createElement.bind(document);
        vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
            if (tagName === 'video') return video;
            if (tagName === 'canvas') return canvas;
            return createElement(tagName);
        });

        const frames = await captureVideoFrames('blob:local', [10, 117.4]);

        expect(frames).toEqual([
            { timeS: 10, image: 'data:image/jpeg;base64,t10' },
            { timeS: 117.4, image: 'data:image/jpeg;base64,t117.4' },
        ]);
        expect([canvas.width, canvas.height]).toEqual([1280, 720]);
        expect(drawImage).toHaveBeenCalledWith(video, 0, 0, 1280, 720);
    });

    it('fails when the video cannot load', async () => {
        const video = document.createElement('video');
        Object.defineProperty(video, 'src', { set: () => queueMicrotask(() => video.dispatchEvent(new Event('error'))) });
        const createElement = document.createElement.bind(document);
        vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => (tagName === 'video' ? video : createElement(tagName)));

        await expect(captureVideoFrames('blob:missing', [1])).rejects.toThrow('loadedmetadata');
    });
});
