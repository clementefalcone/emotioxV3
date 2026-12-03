import simpleheat from 'simpleheat';
import { heatmapPointToPixel, type SpotlightHeatmapPoint } from './spotlightRender';

export interface ColdMapRenderParams {
    intensity: number;
    blur: number;
    threshold: number;
}

type HeatPoint = [number, number, number];

/** Green→cyan gradient for cold map (ignored/low-attention zones) */
export const COLD_MAP_GRADIENT: Record<number, string> = {
    0.35: '#44cc88',
    0.55: '#22bbaa',
    0.75: '#00aacc',
    1.0: '#0088aa',
};

/**
 * Builds simpleheat points with inverted saliency (cold = ignored zones).
 * Every grid cell is emitted, so zones without any saliency point read as fully cold.
 * @param points - Hotspot centroids from prediction
 * @param w - Canvas width
 * @param h - Canvas height
 * @param threshold - Minimum cold weight on 0-100 scale
 * @returns Points for simpleheat
 */
export function buildInvertedColdPoints(
    points: SpotlightHeatmapPoint[],
    w: number,
    h: number,
    threshold: number,
): { heatPoints: HeatPoint[] } {
    if (points.length === 0) {
        return { heatPoints: [] };
    }

    const maxVal = Math.max(...points.map((point) => point.value ?? 1), 0.01);
    const minCold = threshold / 100;
    const gridCols = 32;
    const gridRows = Math.max(1, Math.round(gridCols * (h / w)));
    const cellW = w / gridCols;
    const cellH = h / gridRows;
    const cellPeaks = new Float32Array(gridCols * gridRows);

    for (const point of points) {
        const { px, py, val } = heatmapPointToPixel(point, w, h);
        const col = Math.min(gridCols - 1, Math.max(0, Math.floor(px / cellW)));
        const row = Math.min(gridRows - 1, Math.max(0, Math.floor(py / cellH)));
        const index = row * gridCols + col;
        cellPeaks[index] = Math.max(cellPeaks[index], val);
    }

    const heatPoints: HeatPoint[] = [];
    for (let row = 0; row < gridRows; row++) {
        for (let col = 0; col < gridCols; col++) {
            const coldWeight = 1 - cellPeaks[row * gridCols + col] / maxVal;
            if (coldWeight < minCold) {
                continue;
            }
            heatPoints.push([(col + 0.5) * cellW, (row + 0.5) * cellH, 0.12 + coldWeight * 0.88]);
        }
    }
    return { heatPoints };
}

/**
 * Renders cold-map overlay on a canvas (image or video frame).
 * @param targetCtx - Destination canvas context
 * @param source - Stimulus image or video frame
 * @param w - Canvas width
 * @param h - Canvas height
 * @param points - Hotspot centroids from prediction
 * @param params - Cold map tuning parameters
 * @param heatCanvasRef - Reusable offscreen canvas for simpleheat
 */
export function renderColdMapComposite(
    targetCtx: CanvasRenderingContext2D,
    source: CanvasImageSource,
    w: number,
    h: number,
    points: SpotlightHeatmapPoint[],
    params: ColdMapRenderParams,
    heatCanvasRef: { current: HTMLCanvasElement | null },
): void {
    const { intensity, blur, threshold } = params;

    targetCtx.clearRect(0, 0, w, h);
    targetCtx.drawImage(source, 0, 0, w, h);

    const ambientAlpha = Math.min(0.35, (intensity / 100) * 0.22);
    targetCtx.fillStyle = `rgba(10, 40, 72, ${ambientAlpha})`;
    targetCtx.fillRect(0, 0, w, h);

    if (!heatCanvasRef.current || heatCanvasRef.current.width !== w || heatCanvasRef.current.height !== h) {
        heatCanvasRef.current = document.createElement('canvas');
        heatCanvasRef.current.width = w;
        heatCanvasRef.current.height = h;
    }
    const heatCanvas = heatCanvasRef.current;
    const heatCtx = heatCanvas.getContext('2d', { willReadFrequently: true });
    if (heatCtx) {
        heatCtx.clearRect(0, 0, w, h);
    }

    const { heatPoints } = buildInvertedColdPoints(points, w, h, threshold);
    if (heatPoints.length === 0) {
        return;
    }

    const heat = simpleheat(heatCanvas);
    const minDim = Math.min(w, h);
    const radius = Math.max(12, Math.round(minDim * 0.038));
    const blurFraction = Math.min(0.5, Math.max(0.22, blur / 22));
    heat.radius(radius, Math.round(radius * blurFraction));
    heat.gradient(COLD_MAP_GRADIENT);
    heat.data(heatPoints);
    heat.max(2);
    heat.draw(0.08);

    targetCtx.globalAlpha = Math.min(0.92, (intensity / 100) * 0.82);
    targetCtx.drawImage(heatCanvas, 0, 0);
    targetCtx.globalAlpha = 1;
}
