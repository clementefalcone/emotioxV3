export const ATTENTION_GRID_VERSION = 'attention-grid-v1';
export const ATTENTION_GRID_SIZE = 14;
export const DINO_INPUT_SIZE = 224;
export const DINO_MODEL_URL = 'https://server1.useremotion.com/models/dino-vitb16-cls-fp16-v2.onnx';
const ORT_SCRIPT_URL = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.27.0/dist/ort.webgpu.min.js';
const MODEL_CACHE_NAME = 'emotiox-models';
const IMAGENET_MEAN = [0.485, 0.456, 0.406];
const IMAGENET_STD = [0.229, 0.224, 0.225];

export interface AttentionGridFrame {
    t: number;
    v: number[];
}

export interface AttentionGrid {
    version: typeof ATTENTION_GRID_VERSION;
    durationS: number;
    intervalS: number;
    gridSize: typeof ATTENTION_GRID_SIZE;
    frames: AttentionGridFrame[];
}

export interface AttentionGridProgress {
    processedFrames: number;
    totalFrames: number;
    backend: string;
    downloadedBytes: number;
    totalBytes: number;
}

type ModelDownloadListener = (downloadedBytes: number, totalBytes: number) => void;

interface OrtTensor {
    data: Float32Array;
}

interface OrtSession {
    run(feeds: Record<string, OrtTensor>): Promise<Record<string, OrtTensor>>;
    release(): Promise<void>;
}

interface OrtModule {
    InferenceSession: { create(model: Uint8Array, options: { executionProviders: string[] }): Promise<OrtSession> };
    Tensor: new (type: 'float32', data: Float32Array, dims: number[]) => OrtTensor;
    env: { wasm: { numThreads: number } };
}

export const toDinoInput = (rgba: Uint8ClampedArray): Float32Array => {
    const pixelCount = DINO_INPUT_SIZE * DINO_INPUT_SIZE;
    const input = new Float32Array(3 * pixelCount);
    for (let pixel = 0; pixel < pixelCount; pixel++) {
        for (let channel = 0; channel < 3; channel++) {
            input[channel * pixelCount + pixel] = (rgba[pixel * 4 + channel] / 255 - IMAGENET_MEAN[channel]) / IMAGENET_STD[channel];
        }
    }
    return input;
};

export const toAttentionBytes = (attention: Float32Array): number[] => {
    let low = Infinity;
    let high = -Infinity;
    for (const value of attention) {
        low = Math.min(low, value);
        high = Math.max(high, value);
    }
    const span = high - low;
    return Array.from(attention, (value) => (span > 0 ? Math.round(((value - low) / span) * 255) : 0));
};

export const buildKeyframeTimes = (durationS: number, intervalS: number): number[] =>
    Array.from({ length: Math.ceil(durationS / intervalS) }, (_, index) => Math.round(index * intervalS * 1000) / 1000)
        .filter((t) => t < durationS);

const loadOrt = async (): Promise<OrtModule> => {
    const globalOrt = (window as unknown as { ort?: OrtModule }).ort;
    if (globalOrt) return globalOrt;
    await new Promise<void>((resolve, reject) => {
        const script = document.createElement('script');
        script.src = ORT_SCRIPT_URL;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error(`Failed to load onnxruntime-web from ${ORT_SCRIPT_URL}`));
        document.head.appendChild(script);
    });
    const loadedOrt = (window as unknown as { ort?: OrtModule }).ort;
    if (!loadedOrt) throw new Error(`onnxruntime-web loaded from ${ORT_SCRIPT_URL} but window.ort is missing`);
    return loadedOrt;
};

const readWithProgress = async (response: Response, onDownload: ModelDownloadListener): Promise<Uint8Array<ArrayBuffer>> => {
    const totalBytes = Number(response.headers.get('content-length'));
    const reader = response.body?.getReader();
    if (!reader || !totalBytes) return new Uint8Array(await response.arrayBuffer());
    const bytes = new Uint8Array(totalBytes);
    let downloadedBytes = 0;
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
        bytes.set(chunk.value, downloadedBytes);
        downloadedBytes += chunk.value.length;
        onDownload(downloadedBytes, totalBytes);
    }
    if (downloadedBytes !== totalBytes) {
        throw new Error(`DINO model ${DINO_MODEL_URL} download incomplete: ${downloadedBytes} of ${totalBytes} bytes`);
    }
    return bytes;
};

const fetchModelBytes = async (onDownload: ModelDownloadListener): Promise<Uint8Array> => {
    const cache = await caches.open(MODEL_CACHE_NAME);
    const cached = await cache.match(DINO_MODEL_URL);
    if (cached) return new Uint8Array(await cached.arrayBuffer());
    for (const staleRequest of await cache.keys()) await cache.delete(staleRequest);
    const response = await fetch(DINO_MODEL_URL);
    if (!response.ok) throw new Error(`Failed to download DINO model ${DINO_MODEL_URL}: HTTP ${response.status}`);
    const bytes = await readWithProgress(response, onDownload);
    await cache.put(DINO_MODEL_URL, new Response(bytes));
    return bytes;
};

const createDinoSession = async (ort: OrtModule, onDownload: ModelDownloadListener): Promise<{ session: OrtSession; backend: string }> => {
    const model = await fetchModelBytes(onDownload);
    if ('gpu' in navigator) {
        try {
            return { session: await ort.InferenceSession.create(model, { executionProviders: ['webgpu'] }), backend: 'webgpu' };
        } catch (webGpuError) {
            console.warn(JSON.stringify({ event: 'dino_webgpu_unavailable', error: String(webGpuError) }));
        }
    }
    ort.env.wasm.numThreads = self.crossOriginIsolated ? navigator.hardwareConcurrency : 1;
    return { session: await ort.InferenceSession.create(model, { executionProviders: ['wasm'] }), backend: 'wasm' };
};

const loadVideo = (videoUrl: string): Promise<HTMLVideoElement> => new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.onloadeddata = () => resolve(video);
    video.onerror = () => reject(new Error(`Failed to load video ${videoUrl} for attention grid`));
    video.src = videoUrl;
});

const seekVideo = (video: HTMLVideoElement, timeS: number): Promise<void> => new Promise((resolve) => {
    video.addEventListener('seeked', () => resolve(), { once: true });
    video.currentTime = timeS;
});

export const buildHalvingSteps = (sourceWidth: number, sourceHeight: number): Array<[number, number]> => {
    const steps: Array<[number, number]> = [];
    let width = sourceWidth;
    let height = sourceHeight;
    while (width > DINO_INPUT_SIZE * 2 || height > DINO_INPUT_SIZE * 2) {
        width = Math.max(DINO_INPUT_SIZE, Math.round(width / 2));
        height = Math.max(DINO_INPUT_SIZE, Math.round(height / 2));
        steps.push([width, height]);
    }
    steps.push([DINO_INPUT_SIZE, DINO_INPUT_SIZE]);
    return steps;
};

const drawDownscaled = (
    target: CanvasRenderingContext2D,
    source: CanvasImageSource,
    sourceWidth: number,
    sourceHeight: number,
): void => {
    let current: CanvasImageSource = source;
    let currentWidth = sourceWidth;
    let currentHeight = sourceHeight;
    for (const [width, height] of buildHalvingSteps(sourceWidth, sourceHeight).slice(0, -1)) {
        const step = new OffscreenCanvas(width, height);
        const stepContext = step.getContext('2d');
        if (!stepContext) throw new Error('OffscreenCanvas 2D context unavailable for attention grid');
        stepContext.drawImage(current, 0, 0, currentWidth, currentHeight, 0, 0, width, height);
        current = step;
        currentWidth = width;
        currentHeight = height;
    }
    target.drawImage(current, 0, 0, currentWidth, currentHeight, 0, 0, DINO_INPUT_SIZE, DINO_INPUT_SIZE);
};

export const computeAttentionGrid = async (
    videoUrl: string,
    options: { intervalS: number; signal: AbortSignal; onProgress: (progress: AttentionGridProgress) => void },
): Promise<AttentionGrid> => {
    const ort = await loadOrt();
    const { session, backend } = await createDinoSession(ort, (downloadedBytes, totalBytes) =>
        options.onProgress({ processedFrames: 0, totalFrames: 0, backend: '', downloadedBytes, totalBytes }));
    const video = await loadVideo(videoUrl);
    const canvas = document.createElement('canvas');
    canvas.width = DINO_INPUT_SIZE;
    canvas.height = DINO_INPUT_SIZE;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Canvas 2D context unavailable for attention grid');

    try {
        const keyframeTimes = buildKeyframeTimes(video.duration, options.intervalS);
        const frames: AttentionGridFrame[] = [];
        for (const t of keyframeTimes) {
            options.signal.throwIfAborted();
            await seekVideo(video, t);
            drawDownscaled(context, video, video.videoWidth, video.videoHeight);
            const pixels = context.getImageData(0, 0, DINO_INPUT_SIZE, DINO_INPUT_SIZE).data;
            const input = new ort.Tensor('float32', toDinoInput(pixels), [1, 3, DINO_INPUT_SIZE, DINO_INPUT_SIZE]);
            const output = await session.run({ pixel_values: input });
            frames.push({ t, v: toAttentionBytes(output.attention.data) });
            options.onProgress({ processedFrames: frames.length, totalFrames: keyframeTimes.length, backend, downloadedBytes: 0, totalBytes: 0 });
        }
        return { version: ATTENTION_GRID_VERSION, durationS: video.duration, intervalS: options.intervalS, gridSize: ATTENTION_GRID_SIZE, frames };
    } finally {
        video.removeAttribute('src');
        video.load();
        await session.release();
    }
};
