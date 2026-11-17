import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateEmotionSdk } from '../emotion-sdk';

interface EmotioXApi {
    start: (options?: { apiKey?: string; video?: unknown }) => Promise<void>;
    stop: () => Promise<Record<string, unknown>>;
}

const loadSdk = (fetchResponse: { ok: boolean; status: number; body: unknown }) => {
    const stopTrack = vi.fn();
    const removeVideo = vi.fn();
    const net = { loadFromUri: vi.fn(async () => undefined) };
    const detection = { expressions: { happy: 0.9, neutral: 0.1 }, landmarks: { positions: [] } };
    const faceapi = {
        tf: { version_core: '4.21.0', setWasmPaths: vi.fn(), ready: vi.fn(async () => undefined) },
        nets: { tinyFaceDetector: net, faceLandmark68Net: net, faceExpressionNet: net },
        TinyFaceDetectorOptions: function TinyFaceDetectorOptions() { return {}; },
        detectSingleFace: vi.fn(() => ({ withFaceLandmarks: () => ({ withFaceExpressions: () => Promise.resolve(detection) }) })),
    };
    const window: { faceapi: typeof faceapi; EmotioX?: EmotioXApi } = { faceapi };
    const navigator = {
        mediaDevices: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: stopTrack }] })) },
    };
    const document = {
        createElement: () => ({ setAttribute: vi.fn(), style: {}, readyState: 4, srcObject: null as unknown, remove: removeVideo }),
        body: { appendChild: vi.fn() },
        head: { appendChild: vi.fn() },
    };
    const fetch = vi.fn(async () => ({
        ok: fetchResponse.ok,
        status: fetchResponse.status,
        json: async () => fetchResponse.body,
    }));
    new Function('window', 'navigator', 'document', 'fetch', 'faceapi', generateEmotionSdk({ apiBaseUrl: 'https://api.test', maxSamples: 3 }))(
        window, navigator, document, fetch, faceapi,
    );
    return { sdk: window.EmotioX as EmotioXApi, fetch, faceapi, net, navigator, stopTrack, removeVideo };
};

const captureFrames = async (count: number) => {
    for (let frame = 0; frame < count; frame++) await vi.advanceTimersByTimeAsync(50);
};

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

describe('EmotioX SDK', () => {
    it('requires an API key before touching the camera', async () => {
        const { sdk, navigator } = loadSdk({ ok: true, status: 200, body: {} });

        await expect(sdk.start({})).rejects.toThrow('requires apiKey');
        expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
    });

    it('loads models from the API host, captures samples and sends them with the key on stop', async () => {
        const { sdk, fetch, net, stopTrack, removeVideo } = loadSdk({ ok: true, status: 200, body: { dominantEmotion: 'joy' } });

        await sdk.start({ apiKey: 'emx_key' });
        await captureFrames(5);
        const result = await sdk.stop();

        expect(net.loadFromUri).toHaveBeenCalledWith('https://api.test/media/face-api-models');
        const [url, request] = fetch.mock.calls[0] as unknown as [string, { headers: Record<string, string>; body: string }];
        const { samples } = JSON.parse(request.body);
        expect(url).toBe('https://api.test/v1/emotions/analyze');
        expect(request.headers['X-Api-Key']).toBe('emx_key');
        expect(samples).toHaveLength(3);
        expect(samples[0]).toMatchObject({ emotion: 'joy', confidence: 0.9 });
        expect(result).toEqual({ dominantEmotion: 'joy', failedFrames: 0 });
        expect(stopTrack).toHaveBeenCalled();
        expect(removeVideo).toHaveBeenCalled();
    });

    it('leaves a caller-provided video running', async () => {
        const { sdk, navigator, stopTrack } = loadSdk({ ok: true, status: 200, body: {} });
        const video = { readyState: 4, srcObject: { getTracks: () => [{ stop: stopTrack }] } };

        await sdk.start({ apiKey: 'emx_key', video });
        await captureFrames(1);
        await sdk.stop();

        expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
        expect(stopTrack).not.toHaveBeenCalled();
    });

    it('surfaces the API error message when the key is rejected', async () => {
        const { sdk } = loadSdk({ ok: false, status: 401, body: { message: 'Invalid or revoked API key' } });

        await sdk.start({ apiKey: 'emx_revoked' });
        await captureFrames(1);

        await expect(sdk.stop()).rejects.toThrow('EmotioX: 401 Invalid or revoked API key');
    });

    it('rejects stop without a running capture and a second start while running', async () => {
        const { sdk } = loadSdk({ ok: true, status: 200, body: {} });

        await expect(sdk.stop()).rejects.toThrow('not running');
        await sdk.start({ apiKey: 'emx_key' });
        await expect(sdk.start({ apiKey: 'emx_key' })).rejects.toThrow('already running');
    });
});
