import { describe, expect, it, vi } from 'vitest';
import { paintZoneOutlines } from '../zoneOutlinePainter';

const createRecordingContext = () => ({
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn(() => ({ width: 40 })),
}) as unknown as CanvasRenderingContext2D & Record<'fillRect' | 'strokeRect' | 'fillText', ReturnType<typeof vi.fn>>;

describe('paintZoneOutlines', () => {
    it('maps percent zones to output pixels and scales the border', () => {
        const context = createRecordingContext();
        paintZoneOutlines(context, [{ x: 10, y: 20, width: 50, height: 25, color: '#3B82F6', lineDash: 'solid', fillAlpha: '22' }], { width: 200, height: 100, pixelScale: 2 });
        expect(context.fillRect).toHaveBeenCalledWith(20, 20, 100, 25);
        expect(context.strokeRect).toHaveBeenCalledWith(22, 22, 96, 21);
        expect(context.fillText).not.toHaveBeenCalled();
    });

    it('draws the label above the zone, clamped to the top edge', () => {
        const context = createRecordingContext();
        paintZoneOutlines(context, [{ x: 0, y: 0, width: 50, height: 50, color: '#EF4444', lineDash: 'dashed', fillAlpha: '18', label: 'Logo' }], { width: 100, height: 100, pixelScale: 1 });
        expect(context.fillRect).toHaveBeenNthCalledWith(2, 0, 0, 52, 14);
        expect(context.fillText).toHaveBeenCalledWith('Logo', 6, 7);
    });
});
