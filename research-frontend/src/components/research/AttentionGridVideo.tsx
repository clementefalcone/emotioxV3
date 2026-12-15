import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react';
import { findFrameIndexAt, paintGridFrame } from '../../utils/attentionGridOverlay';
import type { AttentionGrid } from '../../utils/videoAttentionGrid';
import { buildHeatmapPalette } from '../results/cognitive-task/components/paintHeatmap';

interface AttentionGridVideoProps {
    videoUrl: string;
    grid: AttentionGrid;
    videoRef: RefObject<HTMLVideoElement | null>;
    onTimeUpdate: (timeS: number) => void;
    children?: ReactNode;
}

export const AttentionGridVideo = ({ videoUrl, grid, videoRef, onTimeUpdate, children }: AttentionGridVideoProps) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const palette = useMemo(() => buildHeatmapPalette('lab'), []);

    useEffect(() => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        const context = canvas?.getContext('2d');
        if (!video || !canvas || !context) return;
        let callbackId = 0;
        const paintCurrentFrame = (): void => {
            if (canvas.width !== video.videoWidth) canvas.width = video.videoWidth;
            if (canvas.height !== video.videoHeight) canvas.height = video.videoHeight;
            paintGridFrame(context, grid.frames[findFrameIndexAt(grid.frames, video.currentTime)].v, palette);
        };
        const paintEachVideoFrame = (): void => {
            paintCurrentFrame();
            callbackId = video.requestVideoFrameCallback(paintEachVideoFrame);
        };
        callbackId = video.requestVideoFrameCallback(paintEachVideoFrame);
        video.addEventListener('loadeddata', paintCurrentFrame);
        video.addEventListener('seeked', paintCurrentFrame);
        if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) paintCurrentFrame();
        return () => {
            video.cancelVideoFrameCallback(callbackId);
            video.removeEventListener('loadeddata', paintCurrentFrame);
            video.removeEventListener('seeked', paintCurrentFrame);
        };
    }, [grid, videoUrl, palette, videoRef]);

    return (
        <div className="relative h-full w-full">
            <video
                ref={videoRef}
                src={videoUrl}
                onTimeUpdate={(event) => onTimeUpdate(event.currentTarget.currentTime)}
                controls
                muted
                playsInline
                preload="auto"
                className="block h-full w-full object-contain"
                data-testid="grid-heatmap-video"
            />
            <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full object-contain" />
            {children}
        </div>
    );
};
