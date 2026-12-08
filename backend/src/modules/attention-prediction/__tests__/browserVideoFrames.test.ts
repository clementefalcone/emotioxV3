import fs from 'fs';
import { describe, expect, it } from 'vitest';
import { MAX_BROWSER_FRAMES, parseBrowserVideoFrames, writeNearestBrowserFrame } from '../browser-video-frames';

const jpegDataUrl = (marker: number): string => `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, marker]).toString('base64')}`;

describe('parseBrowserVideoFrames', () => {
    it('decodes JPEG data URLs with their time', () => {
        const [frame] = parseBrowserVideoFrames([{ timeS: 12.5, image: jpegDataUrl(1) }]);
        expect(frame.timeS).toBe(12.5);
        expect([...frame.jpeg]).toEqual([0xff, 0xd8, 0xff, 1]);
    });

    it.each([
        ['an empty list', []],
        ['too many frames', Array.from({ length: MAX_BROWSER_FRAMES + 1 }, () => ({ timeS: 0, image: jpegDataUrl(1) }))],
        ['a negative time', [{ timeS: -1, image: jpegDataUrl(1) }]],
        ['a PNG data URL', [{ timeS: 0, image: 'data:image/png;base64,iVBORw0KGgo=' }]],
        ['bytes that are not a JPEG', [{ timeS: 0, image: `data:image/jpeg;base64,${Buffer.from('<svg/>').toString('base64')}` }]],
        ['a frame over 1.5 MB', [{ timeS: 0, image: `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(1.6 * 1024 * 1024)]).toString('base64')}` }]],
    ])('rejects %s', (_label, raw) => {
        expect(() => parseBrowserVideoFrames(raw)).toThrow(/videoFrames/);
    });
});

describe('writeNearestBrowserFrame', () => {
    it('writes the frame closest to the requested time', () => {
        const frames = parseBrowserVideoFrames([{ timeS: 0, image: jpegDataUrl(1) }, { timeS: 20, image: jpegDataUrl(2) }]);
        const framePath = writeNearestBrowserFrame(frames, 14);
        expect([...fs.readFileSync(framePath)]).toEqual([0xff, 0xd8, 0xff, 2]);
        fs.rmSync(framePath);
    });
});
