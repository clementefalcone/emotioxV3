const VIDEO_FORMATS = [
    { mimeType: 'video/webm;codecs=vp9', extension: 'webm' },
    { mimeType: 'video/webm', extension: 'webm' },
    { mimeType: 'video/mp4', extension: 'mp4' },
];

export type VideoFormat = typeof VIDEO_FORMATS[number];

export const findSupportedVideoFormat = (): VideoFormat | undefined =>
    typeof MediaRecorder === 'undefined'
        ? undefined
        : VIDEO_FORMATS.find(format => MediaRecorder.isTypeSupported(format.mimeType));

export const downloadBlob = (blob: Blob, fileName: string): void => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
};
