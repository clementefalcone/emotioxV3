export const AI_AOI_LEVEL_COLORS: Record<string, string> = {
    high: '#EF4444',
    medium: '#F59E0B',
    low: '#94A3B8',
};

export interface ZoneOutline {
    x: number;
    y: number;
    width: number;
    height: number;
    color: string;
    lineDash: 'solid' | 'dashed' | 'dotted';
    fillAlpha: string;
    label?: string;
}

const LABEL_FONT_PX = 10;
const BORDER_PX = 2;

export const paintZoneOutlines = (
    context: CanvasRenderingContext2D,
    zones: ReadonlyArray<ZoneOutline>,
    frame: { width: number; height: number; pixelScale: number },
): void => {
    const border = BORDER_PX * frame.pixelScale;
    zones.forEach(zone => {
        const left = (zone.x / 100) * frame.width;
        const top = (zone.y / 100) * frame.height;
        const width = (zone.width / 100) * frame.width;
        const height = (zone.height / 100) * frame.height;
        context.fillStyle = `${zone.color}${zone.fillAlpha}`;
        context.fillRect(left, top, width, height);
        context.strokeStyle = zone.color;
        context.lineWidth = border;
        context.setLineDash(zone.lineDash === 'dashed' ? [border * 3, border * 2] : zone.lineDash === 'dotted' ? [border, border] : []);
        context.strokeRect(left + border / 2, top + border / 2, width - border, height - border);
        context.setLineDash([]);
        if (!zone.label) return;
        const fontPx = LABEL_FONT_PX * frame.pixelScale;
        context.font = `600 ${fontPx}px Inter, system-ui, sans-serif`;
        context.textBaseline = 'middle';
        context.textAlign = 'left';
        const padding = 6 * frame.pixelScale;
        const labelHeight = fontPx + 4 * frame.pixelScale;
        const labelTop = Math.max(0, top - labelHeight);
        context.fillStyle = zone.color;
        context.fillRect(left, labelTop, context.measureText(zone.label).width + padding * 2, labelHeight);
        context.fillStyle = '#ffffff';
        context.fillText(zone.label, left + padding, labelTop + labelHeight / 2);
    });
};
