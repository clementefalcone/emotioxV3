const MAX_FRAME_WIDTH = 1280;
const JPEG_QUALITY = 0.8;

export interface CapturedVideoFrame {
    timeS: number;
    image: string;
}

const waitForVideoEvent = (video: HTMLVideoElement, eventName: 'loadedmetadata' | 'seeked'): Promise<void> =>
    new Promise((resolve, reject) => {
        const onError = (): void => reject(new Error(`Video failed to load while waiting for ${eventName}`));
        video.addEventListener('error', onError, { once: true });
        video.addEventListener(eventName, () => {
            video.removeEventListener('error', onError);
            resolve();
        }, { once: true });
    });

export const captureVideoFrames = async (videoUrl: string, timesS: number[]): Promise<CapturedVideoFrame[]> => {
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'auto';
    const metadataLoaded = waitForVideoEvent(video, 'loadedmetadata');
    video.src = videoUrl;
    await metadataLoaded;

    const scale = Math.min(1, MAX_FRAME_WIDTH / video.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D context is not available to capture video frames');

    const frames: CapturedVideoFrame[] = [];
    for (const timeS of timesS) {
        const seeked = waitForVideoEvent(video, 'seeked');
        video.currentTime = timeS;
        await seeked;
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        frames.push({ timeS, image: canvas.toDataURL('image/jpeg', JPEG_QUALITY) });
    }
    video.removeAttribute('src');
    video.load();
    return frames;
};
