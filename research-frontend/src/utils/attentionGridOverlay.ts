import { ATTENTION_GRID_SIZE, type AttentionGridFrame } from './videoAttentionGrid';

export const GRID_OVERLAY_THRESHOLD = 64;
export const GRID_OVERLAY_OPACITY = 0.6;

export const findFrameIndexAt = (frames: ReadonlyArray<AttentionGridFrame>, timeS: number): number => {
    let low = 0;
    let high = frames.length - 1;
    let found = 0;
    while (low <= high) {
        const middle = (low + high) >> 1;
        if (frames[middle].t <= timeS) {
            found = middle;
            low = middle + 1;
        } else {
            high = middle - 1;
        }
    }
    return found;
};

export const buildGridPixels = (values: ReadonlyArray<number>, palette: Uint8ClampedArray): Uint8ClampedArray<ArrayBuffer> => {
    const pixels = new Uint8ClampedArray(values.length * 4);
    values.forEach((value, cell) => {
        const strength = Math.max(0, (value - GRID_OVERLAY_THRESHOLD) / (255 - GRID_OVERLAY_THRESHOLD));
        pixels.set(palette.subarray(value * 4, value * 4 + 3), cell * 4);
        pixels[cell * 4 + 3] = Math.round(strength * GRID_OVERLAY_OPACITY * 255);
    });
    return pixels;
};

export const paintGridFrame = (
    target: CanvasRenderingContext2D,
    values: ReadonlyArray<number>,
    palette: Uint8ClampedArray,
): void => {
    const cells = new OffscreenCanvas(ATTENTION_GRID_SIZE, ATTENTION_GRID_SIZE);
    const cellsContext = cells.getContext('2d');
    if (!cellsContext) throw new Error('OffscreenCanvas 2D context unavailable for attention overlay');
    cellsContext.putImageData(new ImageData(buildGridPixels(values, palette), ATTENTION_GRID_SIZE, ATTENTION_GRID_SIZE), 0, 0);
    target.clearRect(0, 0, target.canvas.width, target.canvas.height);
    target.imageSmoothingEnabled = true;
    target.imageSmoothingQuality = 'high';
    target.drawImage(cells, 0, 0, target.canvas.width, target.canvas.height);
};

export interface MediaRect {
    left: number;
    top: number;
    width: number;
    height: number;
}

export const containedMediaRect = (boxWidth: number, boxHeight: number, mediaWidth: number, mediaHeight: number): MediaRect => {
    const scale = Math.min(boxWidth / mediaWidth, boxHeight / mediaHeight);
    const width = mediaWidth * scale;
    const height = mediaHeight * scale;
    return { left: (boxWidth - width) / 2, top: (boxHeight - height) / 2, width, height };
};
