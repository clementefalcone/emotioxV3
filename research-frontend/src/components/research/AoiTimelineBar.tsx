import { useCallback, useEffect, useRef, type MouseEvent as ReactMouseEvent } from 'react';
import { Pause, Play, X } from 'lucide-react';
import type { AoiTimeRange, ManualAOI } from '../../types/attentionPrediction.types';
import { addAoiRange, moveAoiRangeEdge, removeAoiRange, resolveAoiRanges } from '../../utils/aoiTimeRanges';

const THUMBNAIL_COUNT = 12;
const LABEL_COLUMN_CLASS = 'w-32 shrink-0';

export interface AoiTimelineRow {
    aoi: ManualAOI;
    color: string;
}

interface AoiTimelineBarProps {
    rows: AoiTimelineRow[];
    videoUrl: string;
    durationS: number;
    currentTime: number;
    isPlaying: boolean;
    selectedAoiId: string | null;
    onSeek: (time: number) => void;
    onTogglePlay: () => void;
    onSelect: (aoiId: string) => void;
    onRangesChange: (aoiId: string, ranges: AoiTimeRange[]) => void;
}

interface EdgeDrag {
    aoiId: string;
    index: number;
    edge: 'start' | 'end';
}

const formatTime = (seconds: number): string => {
    const minutes = Math.floor(seconds / 60);
    const rest = (seconds % 60).toFixed(1).padStart(4, '0');
    return `${minutes}:${rest}`;
};

const toPercent = (time: number, durationS: number): string => `${(time / durationS) * 100}%`;

export const AoiTimelineBar = ({
    rows,
    videoUrl,
    durationS,
    currentTime,
    isPlaying,
    selectedAoiId,
    onSeek,
    onTogglePlay,
    onSelect,
    onRangesChange,
}: AoiTimelineBarProps) => {
    const trackAreaRef = useRef<HTMLDivElement>(null);
    const dragRef = useRef<EdgeDrag | null>(null);
    const isScrubbingRef = useRef(false);

    const clientXToTime = useCallback((clientX: number): number => {
        const rect = trackAreaRef.current?.getBoundingClientRect();
        if (!rect || rect.width === 0) return 0;
        return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * durationS;
    }, [durationS]);

    useEffect(() => {
        const handleMove = (event: MouseEvent): void => {
            if (isScrubbingRef.current) onSeek(clientXToTime(event.clientX));
            const drag = dragRef.current;
            const row = drag ? rows.find(current => current.aoi.id === drag.aoiId) : undefined;
            if (!drag || !row) return;
            const ranges = resolveAoiRanges(row.aoi.timeRanges, durationS);
            onRangesChange(drag.aoiId, moveAoiRangeEdge(ranges, { index: drag.index, edge: drag.edge, time: clientXToTime(event.clientX) }, durationS));
        };
        const handleUp = (): void => {
            dragRef.current = null;
            isScrubbingRef.current = false;
        };
        window.addEventListener('mousemove', handleMove);
        window.addEventListener('mouseup', handleUp);
        return () => {
            window.removeEventListener('mousemove', handleMove);
            window.removeEventListener('mouseup', handleUp);
        };
    }, [rows, durationS, clientXToTime, onRangesChange, onSeek]);

    if (durationS <= 0) return null;

    const startEdgeDrag = (drag: EdgeDrag) => (event: ReactMouseEvent): void => {
        event.preventDefault();
        event.stopPropagation();
        dragRef.current = drag;
    };

    const thumbnailTimes = Array.from({ length: THUMBNAIL_COUNT }, (_, index) => (index + 0.5) * (durationS / THUMBNAIL_COUNT));

    return (
        <div className="flex flex-col gap-1 px-4 py-2 select-none">
            <div className="flex items-center gap-2">
                <div className={`${LABEL_COLUMN_CLASS} flex items-center gap-2`}>
                    <button
                        type="button"
                        onClick={onTogglePlay}
                        className="rounded-md border border-gray-200 bg-white p-1 text-slate-700 hover:bg-gray-100"
                        title={isPlaying ? 'Pause' : 'Play'}
                    >
                        {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    </button>
                    <span className="text-[11px] tabular-nums text-slate-600">{formatTime(currentTime)} / {formatTime(durationS)}</span>
                </div>
                <div className="flex flex-1 gap-px overflow-hidden rounded-sm" data-testid="aoi-timeline-thumbnails">
                    {thumbnailTimes.map(time => (
                        <button
                            key={time}
                            type="button"
                            onClick={() => onSeek(time)}
                            className="relative h-10 flex-1 overflow-hidden bg-slate-200"
                            title={formatTime(time)}
                        >
                            <video src={`${videoUrl}#t=${time.toFixed(2)}`} preload="metadata" muted playsInline className="pointer-events-none h-full w-full object-cover" />
                        </button>
                    ))}
                </div>
            </div>

            <div className="flex">
                <div className={LABEL_COLUMN_CLASS} />
                <div
                    ref={trackAreaRef}
                    className="relative h-3 flex-1 cursor-pointer rounded-sm bg-slate-100"
                    onMouseDown={event => {
                        isScrubbingRef.current = true;
                        onSeek(clientXToTime(event.clientX));
                    }}
                    data-testid="aoi-timeline-scrubber"
                >
                    <div className="absolute top-0 bottom-0 w-0.5 bg-red-500" style={{ left: toPercent(currentTime, durationS) }} />
                </div>
            </div>

            {rows.map(({ aoi, color }) => {
                const ranges = resolveAoiRanges(aoi.timeRanges, durationS);
                return (
                    <div key={aoi.id} className="flex items-center">
                        <button
                            type="button"
                            onClick={() => onSelect(aoi.id)}
                            className={`${LABEL_COLUMN_CLASS} flex items-center gap-1.5 overflow-hidden pr-2 text-left`}
                        >
                            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: color }} />
                            <span className={`truncate text-xs ${selectedAoiId === aoi.id ? 'font-semibold text-slate-900' : 'text-slate-600'}`}>{aoi.label}</span>
                        </button>
                        <div
                            className="relative h-6 flex-1 rounded-sm bg-slate-50"
                            onDoubleClick={event => onRangesChange(aoi.id, addAoiRange(ranges, clientXToTime(event.clientX), durationS))}
                            title="Double-click to add a time range"
                            data-testid={`aoi-track-${aoi.id}`}
                        >
                            {ranges.map((range, index) => (
                                <div
                                    key={`${range.startTime}-${index}`}
                                    className="group absolute top-1 bottom-1 rounded-sm"
                                    style={{ left: toPercent(range.startTime, durationS), width: toPercent(range.endTime - range.startTime, durationS), backgroundColor: color }}
                                    onDoubleClick={event => event.stopPropagation()}
                                    title={`${formatTime(range.startTime)} – ${formatTime(range.endTime)}`}
                                >
                                    <div className="absolute -left-1 top-0 bottom-0 w-2 cursor-ew-resize" onMouseDown={startEdgeDrag({ aoiId: aoi.id, index, edge: 'start' })} />
                                    <div className="absolute -right-1 top-0 bottom-0 w-2 cursor-ew-resize" onMouseDown={startEdgeDrag({ aoiId: aoi.id, index, edge: 'end' })} />
                                    <button
                                        type="button"
                                        onClick={() => onRangesChange(aoi.id, removeAoiRange(ranges, index))}
                                        className="absolute -top-1.5 right-1 hidden rounded-full bg-white p-0.5 text-slate-500 shadow group-hover:block"
                                        title="Remove time range"
                                    >
                                        <X className="h-2.5 w-2.5" />
                                    </button>
                                </div>
                            ))}
                            <div className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-red-500/70" style={{ left: toPercent(currentTime, durationS) }} />
                        </div>
                    </div>
                );
            })}
        </div>
    );
};
