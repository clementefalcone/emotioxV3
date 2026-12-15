import { useEffect, useState, type RefObject } from 'react';
import type { ManualAOI } from '../../types/attentionPrediction.types';
import { isAoiActiveAt } from '../../utils/aoiTimeRanges';
import { containedMediaRect, type MediaRect } from '../../utils/attentionGridOverlay';

interface VideoAoiOverlayProps {
    videoRef: RefObject<HTMLVideoElement | null>;
    aois: ManualAOI[];
    colors: string[];
    currentTime: number;
    isSideBySide: boolean;
}

export const VideoAoiOverlay = ({ videoRef, aois, colors, currentTime, isSideBySide }: VideoAoiOverlayProps) => {
    const [frameRect, setFrameRect] = useState<MediaRect | null>(null);

    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;
        const measureFrame = (): void => {
            if (!video.videoWidth || !video.videoHeight) return;
            const content = containedMediaRect(video.clientWidth, video.clientHeight, video.videoWidth, video.videoHeight);
            const panelWidth = isSideBySide ? content.width / 2 : content.width;
            setFrameRect({
                left: video.offsetLeft + content.left + (isSideBySide ? panelWidth : 0),
                top: video.offsetTop + content.top,
                width: panelWidth,
                height: content.height,
            });
        };
        const observer = new ResizeObserver(measureFrame);
        observer.observe(video);
        video.addEventListener('loadedmetadata', measureFrame);
        measureFrame();
        return () => {
            observer.disconnect();
            video.removeEventListener('loadedmetadata', measureFrame);
        };
    }, [videoRef, isSideBySide]);

    if (!frameRect) return null;
    return (
        <div className="pointer-events-none absolute" style={frameRect} data-testid="video-aoi-overlay">
            {aois.map((aoi, index) => isAoiActiveAt(aoi.timeRanges, currentTime) && (
                <div
                    key={aoi.id}
                    className="absolute rounded-sm border-2"
                    style={{
                        left: `${aoi.x}%`, top: `${aoi.y}%`,
                        width: `${aoi.width}%`, height: `${aoi.height}%`,
                        borderColor: colors[index % colors.length],
                        backgroundColor: `${colors[index % colors.length]}22`,
                    }}
                />
            ))}
        </div>
    );
};
