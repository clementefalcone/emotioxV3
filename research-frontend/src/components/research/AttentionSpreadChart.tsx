import { useMemo, useState, type MouseEvent } from 'react';
import { summarizeAttentionSpread } from '../../utils/attentionSpread';
import type { AttentionGrid } from '../../utils/videoAttentionGrid';

const BUCKET_COUNT = 160;
const CHART_HEIGHT_PX = 72;
const LINE_COLOR = '#006AFF';

interface AttentionSpreadChartProps {
    grid: AttentionGrid;
    currentTime: number;
    onSeek: (time: number) => void;
}

const formatTime = (seconds: number): string =>
    `${Math.floor(seconds / 60)}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`;

export const AttentionSpreadChart = ({ grid, currentTime, onSeek }: AttentionSpreadChartProps) => {
    const points = useMemo(() => summarizeAttentionSpread(grid, BUCKET_COUNT), [grid]);
    const [hoverIndex, setHoverIndex] = useState<number | null>(null);
    const maxRegions = Math.max(1, ...points.map(point => point.regionCount));
    const toX = (time: number): number => (time / grid.durationS) * 100;
    const toY = (regions: number): number => 100 - (regions / maxRegions) * 100;
    const linePath = points.map(point => `${toX(point.t)},${toY(point.regionCount)}`).join(' ');
    const hovered = hoverIndex === null ? undefined : points[hoverIndex];

    const pointerToTime = (event: MouseEvent<HTMLDivElement>): number => {
        const rect = event.currentTarget.getBoundingClientRect();
        return Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * grid.durationS;
    };
    const handleMove = (event: MouseEvent<HTMLDivElement>): void => {
        const time = pointerToTime(event);
        const nearest = points.reduce((best, point, index) => (Math.abs(point.t - time) < Math.abs(points[best].t - time) ? index : best), 0);
        setHoverIndex(nearest);
    };

    if (points.length === 0) return null;

    return (
        <div className="flex shrink-0 flex-col gap-1 pt-3" data-testid="attention-spread-chart">
            <div className="flex items-baseline justify-between gap-3">
                <span className="text-xs font-semibold text-slate-900">Attention spread · salient regions per moment</span>
                <span className="text-[11px] text-slate-500">Estimated from the stimulus, not a measured emotion</span>
            </div>
            <div className="flex gap-2">
                <div className="flex flex-col justify-between text-right text-[10px] tabular-nums text-slate-500" style={{ height: CHART_HEIGHT_PX }}>
                    <span>{maxRegions.toFixed(0)}</span>
                    <span>0</span>
                </div>
                <div
                    className="relative flex-1 cursor-pointer"
                    style={{ height: CHART_HEIGHT_PX }}
                    onMouseMove={handleMove}
                    onMouseLeave={() => setHoverIndex(null)}
                    onClick={(event) => onSeek(pointerToTime(event))}
                >
                    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
                        <line x1="0" x2="100" y1="100" y2="100" stroke="#CBD5E1" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                        <line x1="0" x2="100" y1="50" y2="50" stroke="#E2E8F0" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                        <polyline points={linePath} fill="none" stroke={LINE_COLOR} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                        <line x1={toX(currentTime)} x2={toX(currentTime)} y1="0" y2="100" stroke="#EF4444" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
                        {hovered && (
                            <line x1={toX(hovered.t)} x2={toX(hovered.t)} y1="0" y2="100" stroke="#94A3B8" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
                        )}
                    </svg>
                    {hovered && (
                        <div
                            className="pointer-events-none absolute -top-2 z-10 flex -translate-y-full flex-col rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 shadow-sm"
                            style={{ left: `${Math.min(85, toX(hovered.t))}%` }}
                        >
                            <span className="font-semibold text-slate-900">{formatTime(hovered.t)}</span>
                            <span>{hovered.regionCount} salient regions</span>
                            <span>{hovered.areaPercent}% of the frame salient</span>
                        </div>
                    )}
                </div>
            </div>
            <div className="flex justify-between pl-5 text-[10px] tabular-nums text-slate-500">
                <span>0:00</span>
                <span>{formatTime(grid.durationS)}</span>
            </div>
        </div>
    );
};
