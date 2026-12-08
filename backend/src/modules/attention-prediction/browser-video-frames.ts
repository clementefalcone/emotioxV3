import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

export const MAX_BROWSER_FRAMES = 13;
const MAX_FRAME_BYTES = 1.5 * 1024 * 1024;
const JPEG_DATA_URL_PREFIX = 'data:image/jpeg;base64,';

export interface BrowserVideoFrame {
    timeS: number;
    jpeg: Buffer;
}

const isJpeg = (bytes: Buffer): boolean => bytes.length > 2 && bytes[0] === 0xff && bytes[1] === 0xd8;

export const parseBrowserVideoFrames = (raw: unknown): BrowserVideoFrame[] => {
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_BROWSER_FRAMES) {
        throw new Error(`videoFrames must hold 1-${MAX_BROWSER_FRAMES} frames`);
    }
    return raw.map((frame, index) => {
        const { timeS, image } = (frame ?? {}) as { timeS?: unknown; image?: unknown };
        if (typeof timeS !== 'number' || !Number.isFinite(timeS) || timeS < 0) {
            throw new Error(`videoFrames[${index}].timeS must be a non-negative number`);
        }
        if (typeof image !== 'string' || !image.startsWith(JPEG_DATA_URL_PREFIX)) {
            throw new Error(`videoFrames[${index}].image must be a JPEG data URL`);
        }
        const jpeg = Buffer.from(image.slice(JPEG_DATA_URL_PREFIX.length), 'base64');
        if (!isJpeg(jpeg) || jpeg.length > MAX_FRAME_BYTES) {
            throw new Error(`videoFrames[${index}].image is not a JPEG under 1.5 MB`);
        }
        return { timeS, jpeg };
    });
};

export const writeNearestBrowserFrame = (frames: BrowserVideoFrame[], timeS: number): string => {
    const nearest = frames.reduce((best, frame) => (Math.abs(frame.timeS - timeS) < Math.abs(best.timeS - timeS) ? frame : best));
    const framePath = path.join(os.tmpdir(), `browser-frame-${crypto.randomUUID()}.jpg`);
    fs.writeFileSync(framePath, nearest.jpeg);
    return framePath;
};
