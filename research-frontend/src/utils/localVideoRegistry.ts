export interface LocalVideoSource {
    url: string;
    fileName: string;
}

const localVideoSources = new Map<string, LocalVideoSource>();

export const rememberLocalVideo = (mediaId: string, file: File): LocalVideoSource => {
    const previous = localVideoSources.get(mediaId);
    if (previous) URL.revokeObjectURL(previous.url);
    const source = { url: URL.createObjectURL(file), fileName: file.name };
    localVideoSources.set(mediaId, source);
    return source;
};

export const findLocalVideo = (mediaId: string): LocalVideoSource | null => localVideoSources.get(mediaId) ?? null;
