import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { PanelRightOpen, PanelRightClose, Sparkles, Settings2, RotateCw } from 'lucide-react';
import { Drawer } from '../ui/Drawer';
import { type Research, researchService } from '../../services/research.service';
import { researchKeys } from '../../hooks/useResearchQuery';
import { FileUploadAdvanced, type UploadedFile } from '../ui/FileUploadAdvanced';
import { AttentionPredictionCard } from './AttentionPredictionCard';
import { LocalVideoAttentionCard, type LocalVideoAttentionMeta } from './LocalVideoAttentionCard';
import { rememberLocalVideo } from '../../utils/localVideoRegistry';
import { useAttentionGrid } from '../../hooks/useAttentionGrid';
import { computeAoiGridShare } from '../../utils/aoiTimeRanges';
import { buildAttentionSpreadSegments } from '../../utils/attentionSpread';
import { LocalVideoPicker } from './LocalVideoPicker';
import { Save, Trash2 } from 'lucide-react';
import { AiAnalysisPanel } from './AiAnalysisPanel';
import { mediaService, resolveMediaUrl } from '../../services/media.service';
// ponytail: extractVideoFrames no longer needed — dino backend reads video directly
import type { AiAnalysisResult } from '../../types/aiAnalysis.types';
import type { ManualAOI } from '../../types/attentionPrediction.types';
import {
    canRunPredictionGate,
    isLegacyAttentionStimulus,
    isNewAttentionStimulus,
    isPredictionRunning,
    type AttentionPredictionTabId,
} from '../../utils/attentionPrediction.utils';
import { cn } from '../../lib/utils';
import {
    CRITERIA_PRESETS_KEY,
    CUSTOM_CRITERIA_LABEL,
    DEFAULT_ATTENTION_CRITERIA,
    isAttentionCriteriaConfigured,
    DEFAULT_CRITERIA_LABEL,
    DEFAULT_CRITERIA_PRESETS,
    LEGACY_PROMPT_PRESETS_KEY,
    matchCriteriaPresetName,
    mergeDefaultCriteriaPresets,
    RECOMMENDED_CRITERIA_TEMPLATE,
    resolveAttentionCriteriaLabel,
    resolveCriteriaNameForSave,
    type CriteriaPreset,
} from '../../constants/attentionPredictionCriteria';

const ATTENTION_SPREAD_SEGMENTS = 12;

interface VideoFrame {
    mediaId: string;
    timestamp: number;
    heatmapData?: Array<{ x: number; y: number; value: number }>;
}

interface StimulusItem {
    url: string;
    mediaId: string;
    name: string;
    heatmapData?: Array<{ x: number; y: number; value: number }>;
    processedAt?: string;
    predictionError?: string;
    predictionErrorAt?: string;
    predictionStartedAt?: string;
    /** Video stimulus: true when the original file is a video */
    isVideo?: boolean;
    /** Per-frame predictions for video stimuli */
    frames?: VideoFrame[];
    /** AI analysis result from GPT-4o Vision */
    aiAnalysis?: Record<string, unknown>;
    aiAnalysisError?: string;
    /** Auto-presets from prediction pipeline */
    autoPresets?: { blur: number; opacity: number; threshold: number };
    /** Gridded AOIs detected from saliency map */
    griddedAOIs?: Array<{ label: string; x: number; y: number; width: number; height: number; attention: number; rank: number }>;
    /** Temporal grid — per-cell attention time series for video */
    temporalGrid?: Array<{ label: string; row: number; col: number; timeSeries: number[] }>;
    /** Video prediction metadata */
    videoPredictionMeta?: { totalFrames: number; failedFrames: number; processingTimeMs: number; fps: number };
    /** Manual AOIs drawn by researcher */
    aois?: ManualAOI[];
    aoiSkipped?: boolean;
    /** Dense thermal map from TASED-Net (base64 Uint8Array) */
    thermalMap?: string;
    thermalMapWidth?: number;
    thermalMapHeight?: number;
    /** Pre-rendered heatmap video URL from DINO server-side render */
    heatmapVideoUrl?: string;
    /** Overlay-only video URL (heatmap without original) */
    overlayOnlyUrl?: string;
    /** Relative media path to rendered heatmap video */
    heatmapVideoPath?: string;
    /** Per-frame grid cell metadata from DINO render */
    gridMetadata?: Array<{ timestamp: number; cells: Array<{ label: string; percentage: number }> }>;
    isLocalVideo?: boolean;
    attentionGridUrl?: string;
    attentionGridMeta?: LocalVideoAttentionMeta;
}

interface AttentionPredictionViewProps {
    research: Research;
    stimulusId: string;
}

const DEFAULT_ATTENTION_PROMPT = DEFAULT_ATTENTION_CRITERIA;

/**
 * View for Attention Prediction — upload stimuli, define AOIs, predict heatmap, optional AI analysis.
 */
export const AttentionPredictionView = ({ research, stimulusId }: AttentionPredictionViewProps) => {
    const queryClient = useQueryClient();
    const navigate = useNavigate();
    const [isUploading, setIsUploading] = useState(false);
    const [isProcessing, setIsProcessing] = useState(false);
    const [isPredicting, setIsPredicting] = useState(false);
    const [analyzeElapsed, setAnalyzeElapsed] = useState(0);
    const [predictElapsed, setPredictElapsed] = useState(0);
    const analyzeTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const predictTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const [isDeletingId, setIsDeletingId] = useState<string | null>(null);
    const [showUploadModal, setShowUploadModal] = useState(false);
    const [aiPanelOpen, setAiPanelOpen] = useState(true);
    const [pendingImportAois, setPendingImportAois] = useState<AiAnalysisResult['autoAois'] | undefined>(undefined);

    // Video prediction state
    const [videoProgress, setVideoProgress] = useState<{
        phase: 'extracting' | 'uploading' | 'predicting' | 'accumulating' | 'hybrid' | 'complete' | 'error';
        current: number;
        total: number;
        message: string;
    } | null>(null);
    const videoSSERef = useRef<EventSource | null>(null);

    // Cleanup SSE on unmount
    useEffect(() => {
        return () => { videoSSERef.current?.close(); };
    }, []);

    // Prompt editor state
    const [isPromptOpen, setIsPromptOpen] = useState(false);
    const [promptDraft, setPromptDraft] = useState('');
    const [draftCriteriaName, setDraftCriteriaName] = useState(DEFAULT_CRITERIA_LABEL);
    const [isSavingPrompt, setIsSavingPrompt] = useState(false);

    const [presets, setPresets] = useState<CriteriaPreset[]>(() => {
        try {
            const stored = JSON.parse(localStorage.getItem(CRITERIA_PRESETS_KEY) || '[]') as CriteriaPreset[];
            if (stored.length > 0) return mergeDefaultCriteriaPresets(stored);
            const legacy = JSON.parse(localStorage.getItem(LEGACY_PROMPT_PRESETS_KEY) || '[]') as CriteriaPreset[];
            if (legacy.length > 0) {
                const mergedLegacy = mergeDefaultCriteriaPresets(legacy);
                localStorage.setItem(CRITERIA_PRESETS_KEY, JSON.stringify(mergedLegacy));
                return mergedLegacy;
            }
            return DEFAULT_CRITERIA_PRESETS;
        } catch {
            return DEFAULT_CRITERIA_PRESETS;
        }
    });
    const [newPresetName, setNewPresetName] = useState('');
    const [showSavePreset, setShowSavePreset] = useState(false);

    const savePreset = useCallback((name: string, prompt: string) => {
        const updated = [...presets.filter(p => p.name !== name), { name, prompt }];
        setPresets(updated);
        localStorage.setItem(CRITERIA_PRESETS_KEY, JSON.stringify(updated));
        setDraftCriteriaName(name);
        setNewPresetName('');
        setShowSavePreset(false);
    }, [presets]);

    const deletePreset = useCallback((name: string) => {
        const updated = presets.filter(p => p.name !== name);
        setPresets(updated);
        localStorage.setItem(CRITERIA_PRESETS_KEY, JSON.stringify(updated));
    }, [presets]);

    const savedPrompt = useMemo(() => {
        const settings = research.settings as Record<string, unknown> | undefined;
        return (typeof settings?.attentionPrompt === 'string' ? settings.attentionPrompt : '') as string;
    }, [research.settings]);

    const savedCriteriaName = useMemo(() => {
        const settings = research.settings as Record<string, unknown> | undefined;
        return (typeof settings?.attentionCriteriaName === 'string' ? settings.attentionCriteriaName : '') as string;
    }, [research.settings]);

    useEffect(() => {
        const nextPrompt = savedPrompt || DEFAULT_ATTENTION_PROMPT;
        setPromptDraft(nextPrompt);
        setDraftCriteriaName(
            resolveAttentionCriteriaLabel(savedCriteriaName, savedPrompt, presets),
        );
    }, [savedPrompt, savedCriteriaName, presets]);

    const activeCriteriaLabel = useMemo(
        () => resolveAttentionCriteriaLabel(savedCriteriaName, savedPrompt, presets),
        [savedCriteriaName, savedPrompt, presets],
    );

    const hasCriteriaConfigured = useMemo(
        () => isAttentionCriteriaConfigured(savedCriteriaName, savedPrompt),
        [savedCriteriaName, savedPrompt],
    );

    const [workflowFocusTab, setWorkflowFocusTab] = useState<AttentionPredictionTabId | undefined>();

    const handlePromptDraftChange = useCallback((value: string): void => {
        setPromptDraft(value);
        const matchedPreset = matchCriteriaPresetName(value, presets);
        if (!value.trim() || value.trim() === DEFAULT_ATTENTION_PROMPT.trim()) {
            setDraftCriteriaName(DEFAULT_CRITERIA_LABEL);
            return;
        }
        setDraftCriteriaName(matchedPreset ?? CUSTOM_CRITERIA_LABEL);
    }, [presets]);

    const handleSavePrompt = useCallback(async () => {
        setIsSavingPrompt(true);
        try {
            const freshRes = await researchService.getById(research.id);
            const freshSettings = (freshRes.research.settings as Record<string, unknown>) || {};
            const value = promptDraft.trim() === DEFAULT_ATTENTION_PROMPT.trim() ? '' : promptDraft.trim();
            const criteriaName = resolveCriteriaNameForSave(promptDraft, draftCriteriaName, presets);
            await researchService.update(research.id, {
                settings: {
                    ...freshSettings,
                    attentionPrompt: value,
                    attentionCriteriaName: criteriaName,
                },
            });
            queryClient.invalidateQueries({ queryKey: researchKeys.detail(research.id) });
        } finally {
            setIsSavingPrompt(false);
        }
    }, [promptDraft, draftCriteriaName, presets, research.id, queryClient]);

    const isPromptModified = promptDraft.trim() !== (savedPrompt || DEFAULT_ATTENTION_PROMPT).trim()
        || draftCriteriaName !== activeCriteriaLabel;

    const stimuli = useMemo(() => {
        const settings = (research.settings as { stimuli?: StimulusItem[] }) || {};
        return settings.stimuli || [];
    }, [research.settings]);

    const rawActiveStimulus = stimuli.find(s => s.mediaId === stimulusId) || stimuli[0];
    // Derive isVideo from name if not explicitly set (backwards compat for stimuli saved before v0.76.0)
    const activeStimulus = rawActiveStimulus ? {
        ...rawActiveStimulus,
        isVideo: rawActiveStimulus.isVideo ?? /\.(mp4|webm|mov|quicktime)$/i.test(rawActiveStimulus.name),
    } : undefined;
    const { grid: attentionGrid } = useAttentionGrid(activeStimulus?.isVideo ? activeStimulus.attentionGridUrl : undefined);
    const aiAnalysis = activeStimulus?.aiAnalysis as AiAnalysisResult | undefined;
    const hasAnalysis = Boolean(aiAnalysis);
    const [liveAois, setLiveAois] = useState<ManualAOI[]>([]);

    useEffect(() => {
        setLiveAois(activeStimulus?.aois ?? []);
        setVideoProgress(null);
        videoSSERef.current?.close();
        videoSSERef.current = null;
        // Reset live AOIs + video state only when switching stimulus
        // eslint-disable-next-line react-hooks/exhaustive-deps -- avoid overwriting in-memory edits on research refetch
    }, [activeStimulus?.mediaId]);

    const canRunPrediction = canRunPredictionGate(
        liveAois.length,
        Boolean(activeStimulus?.aoiSkipped),
    );

    const persistStimuli = useCallback(async (updated: StimulusItem[]) => {
        const freshRes = await researchService.getById(research.id);
        const freshSettings = (freshRes.research.settings as Record<string, unknown>) || {};
        await researchService.update(research.id, {
            settings: {
                ...freshSettings,
                stimuli: updated,
                stimulusUrl: updated[0]?.url,
                stimulusMediaId: updated[0]?.mediaId,
            },
        });
        queryClient.invalidateQueries({ queryKey: researchKeys.detail(research.id) });
    }, [research.id, queryClient]);

    const startAnalyzeTimer = useCallback(() => {
        setAnalyzeElapsed(0);
        if (analyzeTimerRef.current) clearInterval(analyzeTimerRef.current);
        analyzeTimerRef.current = setInterval(() => setAnalyzeElapsed(prev => prev + 1), 1000);
    }, []);

    const stopAnalyzeTimer = useCallback(() => {
        if (analyzeTimerRef.current) {
            clearInterval(analyzeTimerRef.current);
            analyzeTimerRef.current = null;
        }
    }, []);

    const startPredictTimer = useCallback(() => {
        setPredictElapsed(0);
        if (predictTimerRef.current) clearInterval(predictTimerRef.current);
        predictTimerRef.current = setInterval(() => setPredictElapsed(prev => prev + 1), 1000);
    }, []);

    const stopPredictTimer = useCallback(() => {
        if (predictTimerRef.current) {
            clearInterval(predictTimerRef.current);
            predictTimerRef.current = null;
        }
    }, []);

    const runPrediction = useCallback(async (mediaId: string, manualAois?: ManualAOI[]) => {
        setIsPredicting(true);
        startPredictTimer();
        try {
            const aoiPayload = manualAois?.map(a => ({
                label: a.label,
                x: a.x,
                y: a.y,
                width: a.width,
                height: a.height,
            }));
            await mediaService.predictAttention(research.id, mediaId, undefined, undefined, aoiPayload);
        } catch {
            // Error persisted on stimulus by backend; user can retry
        } finally {
            stopPredictTimer();
            setIsPredicting(false);
            queryClient.invalidateQueries({ queryKey: researchKeys.detail(research.id) });
        }
    }, [research.id, queryClient, startPredictTimer, stopPredictTimer]);

    const runAnalysis = useCallback(async (mediaId: string, manualAois?: ManualAOI[]) => {
        setIsProcessing(true);
        startAnalyzeTimer();
        try {
            const aoiPayload = manualAois?.map(a => ({
                label: a.label,
                x: a.x,
                y: a.y,
                width: a.width,
                height: a.height,
                ...(attentionGrid ? { timeRanges: a.timeRanges, attentionPercent: computeAoiGridShare(a, attentionGrid) } : {}),
            }));
            const attentionSpread = attentionGrid ? buildAttentionSpreadSegments(attentionGrid, ATTENTION_SPREAD_SEGMENTS) : undefined;
            await mediaService.analyzeAttention(research.id, mediaId, aoiPayload, attentionSpread);
            queryClient.invalidateQueries({ queryKey: researchKeys.detail(research.id) });
        } catch {
            // User can retry via header button
        } finally {
            stopAnalyzeTimer();
            setIsProcessing(false);
        }
    }, [research.id, queryClient, startAnalyzeTimer, stopAnalyzeTimer, attentionGrid]);

    const handleAoiSkippedChange = useCallback(async (skipped: boolean, mediaId: string) => {
        const updated = stimuli.map(s =>
            s.mediaId === mediaId ? { ...s, aoiSkipped: skipped } : s,
        );
        await persistStimuli(updated);
    }, [stimuli, persistStimuli]);
    const processVideoStimulus = useCallback(async (videoStimulus: StimulusItem, _videoUrl: string, freshAois?: ManualAOI[]) => {
        try {
            setVideoProgress({ phase: 'predicting', current: 0, total: 0, message: 'Starting video prediction...' });

            // Use fresh AOIs from the card (avoids race with async persistAois) or fall back to persisted
            const effectiveAois = freshAois ?? videoStimulus.aois ?? [];

            // Detect grid config from AOI sources — cell dimensions are exact (100/cols, 100/rows)
            const gridAois = effectiveAois.filter(a => a.source === 'imported-grid');
            const gridConfig = gridAois.length > 0 && gridAois[0].width > 0 && gridAois[0].height > 0
                ? (() => {
                    const cols = Math.round(100 / gridAois[0].width);
                    const rows = Math.round(100 / gridAois[0].height);
                    return cols >= 2 && rows >= 2 ? { cols, rows } : undefined;
                })()
                : undefined;

            // Extract time ranges from AOIs
            const aoiTimeRanges = effectiveAois.flatMap(a => (a.timeRanges ?? []).map(range => ({ aoiId: a.id, ...range })));

            const { jobId } = await mediaService.startVideoPrediction(
                research.id,
                videoStimulus.mediaId,
                [],  // ponytail: dino backend reads video directly, no client-side frames needed
                {
                    aois: effectiveAois,
                    gridConfig,
                    ...(aoiTimeRanges.length > 0 ? { aoiTimeRanges } : {}),
                },
            );

            // Phase 4: Listen to SSE for progress
            const sse = mediaService.connectVideoSSE(research.id, jobId);
            videoSSERef.current = sse;

            sse.addEventListener('frame-complete', (e: MessageEvent) => {
                const data = JSON.parse(e.data);
                setVideoProgress({
                    phase: 'predicting',
                    current: (data.frameIndex ?? 0) + 1,
                    total: data.totalFrames,
                    message: `Predicting frame ${(data.frameIndex ?? 0) + 1}/${data.totalFrames}...`,
                });
            });
            sse.addEventListener('frame-error', (e: MessageEvent) => {
                const data = JSON.parse(e.data);
                setVideoProgress(prev => prev ? {
                    ...prev,
                    current: (data.frameIndex ?? 0) + 1,
                    message: `Frame ${(data.frameIndex ?? 0) + 1} failed, continuing...`,
                } : null);
            });
            sse.addEventListener('accumulating', () => {
                setVideoProgress(prev => prev ? { ...prev, phase: 'accumulating', message: 'Computing accumulated heatmap...' } : null);
            });
            sse.addEventListener('hybrid', () => {
                setVideoProgress(prev => prev ? { ...prev, phase: 'hybrid', message: 'Running semantic saliency fusion...' } : null);
            });
            sse.addEventListener('complete', (e: MessageEvent) => {
                const data = JSON.parse(e.data);
                setVideoProgress({
                    phase: 'complete',
                    current: data.totalFrames,
                    total: data.totalFrames,
                    message: `Complete — ${data.totalFrames} frames in ${Math.round((data.processingTimeMs || 0) / 1000)}s`,
                });
                sse.close();
                videoSSERef.current = null;
                queryClient.invalidateQueries({ queryKey: researchKeys.detail(research.id) });
                // Auto-clear progress after 5s
                setTimeout(() => setVideoProgress(null), 5000);
            });
            sse.addEventListener('error', (e: Event) => {
                // SSE error event — could be connection loss, proxy timeout, or backend error.
                // EventSource fires 'error' on ANY disconnect, including normal proxy timeouts.
                const msgEvent = e as MessageEvent;

                // Check if this is a real backend error (has data with error message)
                let backendError: string | null = null;
                try { backendError = JSON.parse(msgEvent.data).error || null; } catch { /* no data = connection loss */ }

                if (backendError) {
                    // Real error from backend
                    setVideoProgress({ phase: 'error', current: 0, total: 0, message: backendError });
                    sse.close();
                    videoSSERef.current = null;
                    return;
                }

                // Connection lost (LiteSpeed proxy timeout) — backend likely still processing.
                // Poll research data until processedAt appears or max retries exhausted.
                sse.close();
                videoSSERef.current = null;
                setVideoProgress(prev => prev && prev.phase !== 'error' && prev.phase !== 'complete'
                    ? { ...prev, message: 'Processing in background...' }
                    : prev);

                let pollCount = 0;
                const maxPolls = 360;
                const pollInterval = setInterval(async () => {
                    pollCount++;
                    try {
                        await queryClient.invalidateQueries({ queryKey: researchKeys.detail(research.id) });
                        const fresh = queryClient.getQueryData<{ settings?: { stimuli?: Array<{ mediaId: string; processedAt?: string; predictionError?: string; predictionErrorAt?: string }> } }>(researchKeys.detail(research.id));
                        const stim = fresh?.settings?.stimuli?.find(s => s.mediaId === videoStimulus.mediaId);
                        if (stim?.processedAt && stim.processedAt !== videoStimulus.processedAt) {
                            clearInterval(pollInterval);
                            setVideoProgress({ phase: 'complete', current: 0, total: 0, message: 'Processing completed' });
                            setTimeout(() => setVideoProgress(null), 3000);
                            return;
                        }
                        if (stim?.predictionError && stim.predictionErrorAt !== videoStimulus.predictionErrorAt) {
                            clearInterval(pollInterval);
                            setVideoProgress({ phase: 'error', current: 0, total: 0, message: stim.predictionError });
                            return;
                        }
                    } catch { /* network error, keep polling */ }
                    setVideoProgress(prev => prev && prev.phase !== 'complete' && prev.phase !== 'error'
                        ? { ...prev, message: `Processing in background... (${pollCount * 10}s)` }
                        : prev);
                    if (pollCount >= maxPolls) {
                        clearInterval(pollInterval);
                        setVideoProgress({ phase: 'error', current: 0, total: 0, message: 'Timeout exceeded. Please reload the page.' });
                    }
                }, 10_000);
            });
        } catch (err) {
            setVideoProgress({
                phase: 'error',
                current: 0,
                total: 0,
                message: err instanceof Error ? err.message : 'Video processing failed',
            });
        }
    }, [research.id, queryClient]);

    const handleFilesChange = useCallback(async (files: UploadedFile[]) => {
        const newStimuli: StimulusItem[] = files
            .filter(f => f.status === 'uploaded' && f.mediaId)
            .map(f => ({
                url: f.url || '',
                mediaId: f.mediaId!,
                name: f.name,
                isVideo: f.type?.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(f.name),
            }));

        if (newStimuli.length === 0) return;

        const existingIds = new Set(stimuli.map(s => s.mediaId));
        const merged = [
            ...stimuli,
            ...newStimuli.filter(s => !existingIds.has(s.mediaId)),
        ];

        await persistStimuli(merged);

        // AOI-first manual flow: no auto-trigger for images OR video.
        // Researcher defines AOIs → sets criteria → triggers predict manually.
    }, [stimuli, persistStimuli]);

    const handleAddLocalVideo = useCallback(async (file: File) => {
        const mediaId = crypto.randomUUID();
        rememberLocalVideo(mediaId, file);
        await persistStimuli([...stimuli, { url: '', mediaId, name: file.name, isVideo: true, isLocalVideo: true }]);
        setShowUploadModal(false);
        navigate(`/research/${research.id}/builder/stimulus/${mediaId}`);
    }, [stimuli, persistStimuli, navigate, research.id]);

    const handleDelete = useCallback(async (mediaId: string) => {
        setIsDeletingId(mediaId);
        try {
            if (stimuli.some(s => s.mediaId === mediaId && s.attentionGridUrl)) {
                await mediaService.deleteVideoAttentionGrid(research.id, mediaId);
            }
            const updated = stimuli.filter(s => s.mediaId !== mediaId);
            await persistStimuli(updated);
        } finally {
            setIsDeletingId(null);
        }
    }, [stimuli, persistStimuli, research.id]);

    const showAiPanel = Boolean(activeStimulus) && !activeStimulus?.isLocalVideo;
    const isNewStimulus = activeStimulus
        ? isNewAttentionStimulus(activeStimulus.processedAt, hasAnalysis)
        : false;
    const heatmapPointCount = activeStimulus?.heatmapData?.length ?? 0;
    const hasHeatmapOrVideo = heatmapPointCount > 0 || Boolean(activeStimulus?.heatmapVideoUrl);
    const needsHeatmapRegeneration = Boolean(
        activeStimulus && hasAnalysis && heatmapPointCount === 0 && !activeStimulus?.heatmapVideoUrl,
    );
    const isLegacyStimulus = activeStimulus
        ? isLegacyAttentionStimulus(
            activeStimulus.processedAt,
            heatmapPointCount,
            hasAnalysis,
            liveAois.length,
            Boolean(activeStimulus.aoiSkipped),
            Boolean(activeStimulus.heatmapVideoUrl),
        )
        : false;

    return (
        <div className="flex h-full overflow-hidden">
            {/* Left: main content area (scrollable) */}
            <div className={cn(
                'flex h-full min-h-0 flex-1 flex-col p-6',
                activeStimulus ? 'overflow-hidden' : 'overflow-y-auto',
            )}>
                {/* Analysis Prompt Drawer */}
                <Drawer
                    isOpen={isPromptOpen}
                    onClose={() => setIsPromptOpen(false)}
                    title="Analysis criteria"
                    width="lg"
                >
                    <div className="space-y-4">
                        <div className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2">
                            <p className="text-xs font-medium uppercase tracking-wide text-blue-600">
                                Active criteria
                            </p>
                            <p className="text-sm font-semibold text-blue-900 mt-0.5">
                                {draftCriteriaName}
                            </p>
                            <p className="text-xs text-blue-700 mt-1">
                                This name is shown in the stimulus header after applying to the study.
                            </p>
                        </div>
                        <p className="text-sm text-gray-500">
                            Customize the criteria sent to the AI for heatmap and analysis. Changes apply only to future runs.
                        </p>

                        <button
                            type="button"
                            onClick={() => {
                                if (promptDraft.trim() && promptDraft.trim() !== RECOMMENDED_CRITERIA_TEMPLATE.trim()) {
                                    if (!window.confirm('Replace current criteria with the recommended template?')) return;
                                }
                                handlePromptDraftChange(RECOMMENDED_CRITERIA_TEMPLATE);
                            }}
                            className="text-sm text-blue-600 hover:text-blue-800 font-medium"
                        >
                            Insert recommended template
                        </button>

                        <textarea
                            value={promptDraft}
                            onChange={(e) => handlePromptDraftChange(e.target.value)}
                            rows={20}
                            autoFocus
                            onKeyDown={(e) => {
                                if (e.key === 'Backspace' || e.key === 'Delete') {
                                    e.stopPropagation();
                                }
                            }}
                            className="w-full text-sm text-gray-700 border rounded-md p-3 resize-y focus:outline-none focus:ring-1 focus:ring-blue-400 focus:border-blue-400"
                        />
                        <div className="flex items-center justify-between pt-2">
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => handlePromptDraftChange(DEFAULT_ATTENTION_PROMPT)}
                                    className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700 transition-colors"
                                >
                                    <RotateCw className="w-3.5 h-3.5" />
                                    Default
                                </button>
                                {showSavePreset ? (
                                    <div className="flex items-center gap-1.5">
                                        <input
                                            type="text"
                                            value={newPresetName}
                                            onChange={e => setNewPresetName(e.target.value)}
                                            placeholder="Preset name..."
                                            className="px-2 py-1 text-xs border rounded focus:outline-none focus:ring-1 focus:ring-blue-400 w-36"
                                            autoFocus
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' && newPresetName.trim()) {
                                                    savePreset(newPresetName.trim(), promptDraft);
                                                }
                                                if (e.key === 'Escape') {
                                                    setShowSavePreset(false);
                                                }
                                                if (e.key === 'Backspace' || e.key === 'Delete') {
                                                    e.stopPropagation();
                                                }
                                            }}
                                        />
                                        <button
                                            type="button"
                                            disabled={!newPresetName.trim()}
                                            onClick={() => savePreset(newPresetName.trim(), promptDraft)}
                                            className="px-2 py-1 text-xs font-medium text-white bg-green-600 rounded hover:bg-green-700 disabled:opacity-40 transition-colors"
                                        >
                                            Save
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setShowSavePreset(false)}
                                            className="px-2 py-1 text-xs text-gray-500 hover:text-gray-700 transition-colors"
                                        >
                                            Cancel
                                        </button>
                                    </div>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => setShowSavePreset(true)}
                                        className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 transition-colors"
                                    >
                                        <Save className="w-3.5 h-3.5" />
                                        Save as preset
                                    </button>
                                )}
                            </div>
                            <button
                                type="button"
                                disabled={!isPromptModified || isSavingPrompt}
                                onClick={() => { void handleSavePrompt(); setIsPromptOpen(false); }}
                                className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                            >
                                {isSavingPrompt ? 'Saving...' : 'Apply to study'}
                            </button>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-1">
                            The criteria guides the AI analysis. To update the heatmap, use "Regenerate heatmap".
                        </p>

                        {/* Presets — below actions */}
                        {presets.length > 0 && (
                            <div className="pt-2 border-t border-gray-100">
                                <div className="flex flex-wrap gap-1.5">
                                    {presets.map(p => (
                                        <div key={p.name} className="flex items-center gap-0.5">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setPromptDraft(p.prompt);
                                                    setDraftCriteriaName(p.name);
                                                }}
                                                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                                                    draftCriteriaName === p.name
                                                        ? 'bg-blue-100 text-blue-700 border border-blue-200'
                                                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200 border border-transparent'
                                                }`}
                                            >
                                                {p.name}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => deletePreset(p.name)}
                                                className="p-0.5 text-gray-300 hover:text-red-500 transition-colors"
                                                title="Delete preset"
                                            >
                                                <Trash2 className="w-3 h-3" />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </Drawer>

                {activeStimulus?.isLocalVideo ? (
                    <LocalVideoAttentionCard
                        key={activeStimulus.mediaId}
                        researchId={research.id}
                        mediaId={activeStimulus.mediaId}
                        name={activeStimulus.name}
                        attentionGridUrl={activeStimulus.attentionGridUrl}
                        attentionGridMeta={activeStimulus.attentionGridMeta}
                        isDeleting={isDeletingId === activeStimulus.mediaId}
                        onDelete={() => void handleDelete(activeStimulus.mediaId)}
                        onGridStored={() => void queryClient.invalidateQueries({ queryKey: researchKeys.detail(research.id) })}
                    />
                ) : activeStimulus ? (
                    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                        {(needsHeatmapRegeneration || isLegacyStimulus) && (
                            <div className="mb-4 flex shrink-0 flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                                {needsHeatmapRegeneration && (
                                    <div className="flex items-center justify-between gap-3">
                                        <span>This stimulus has AI analysis but no TranSalNet heatmap. Generate the heatmap to see the actual prediction.</span>
                                        <button
                                            type="button"
                                            onClick={() => void runPrediction(activeStimulus.mediaId, liveAois)}
                                            disabled={isPredicting}
                                            className="shrink-0 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                                        >
                                            Regenerate heatmap
                                        </button>
                                    </div>
                                )}
                                {isLegacyStimulus && (
                                    <p>
                                        Results from the previous flow (auto-analysis). Follow the steps:
                                        define zones → criteria → generate heatmap → analyze with AI.
                                        Current results are not shown until the flow is completed.
                                    </p>
                                )}
                            </div>
                        )}
                        <AttentionPredictionCard
                            className="min-h-0 flex-1"
                            imageUrl={activeStimulus.url}
                            title={activeStimulus.name}
                            heatmapData={activeStimulus.heatmapData}
                            onDelete={() => handleDelete(activeStimulus.mediaId)}
                            isDeleting={isDeletingId === activeStimulus.mediaId}
                            researchId={research.id}
                            stimulusMediaId={activeStimulus.mediaId}
                            isVideo={activeStimulus.isVideo}
                            videoFrames={activeStimulus.frames}
                            aiAnalysis={aiAnalysis}
                            pendingImportAois={pendingImportAois}
                            onImportAoisDone={() => setPendingImportAois(undefined)}
                            onAddMore={() => setShowUploadModal(true)}
                            onRunAnalysis={(aois) => void runAnalysis(activeStimulus.mediaId, aois)}
                            onRunPrediction={activeStimulus.isVideo
                                ? (aois) => {
                                    const videoUrl = activeStimulus.url.startsWith('http') ? activeStimulus.url : resolveMediaUrl(activeStimulus.url);
                                    void processVideoStimulus(activeStimulus, videoUrl, aois);
                                }
                                : (aois) => void runPrediction(activeStimulus.mediaId, aois)}
                            isPredicting={isPredicting}
                            predictElapsed={predictElapsed}
                            predictionError={activeStimulus.predictionError}
                            predictionStartedAt={isPredictionRunning(activeStimulus) ? activeStimulus.predictionStartedAt : undefined}
                            attentionGrid={attentionGrid}
                            initialTab={isNewStimulus ? 'aoi-editor' : undefined}
                            workflowFocusTab={workflowFocusTab}
                            onWorkflowFocusTabHandled={() => setWorkflowFocusTab(undefined)}
                            isCriteriaDrawerOpen={isPromptOpen}
                            aoiSkipped={Boolean(activeStimulus.aoiSkipped)}
                            onAoiSkippedChange={(skipped) => void handleAoiSkippedChange(skipped, activeStimulus.mediaId)}
                            onAoiListChange={setLiveAois}
                            autoPresets={activeStimulus.autoPresets as { blur: number; opacity: number; threshold: number } | undefined}
                            isAnalyzing={isProcessing}
                            analyzeElapsed={analyzeElapsed}
                            onProcessVideo={activeStimulus.isVideo ? (aois?: ManualAOI[]) => {
                                const videoUrl = activeStimulus.url.startsWith('http') ? activeStimulus.url : resolveMediaUrl(activeStimulus.url);
                                void processVideoStimulus(activeStimulus, videoUrl, aois ?? liveAois);
                            } : undefined}
                            videoProgress={videoProgress}
                            onDismissVideoProgress={() => setVideoProgress(null)}
                            thermalMap={activeStimulus.thermalMap}
                            thermalMapWidth={activeStimulus.thermalMapWidth}
                            thermalMapHeight={activeStimulus.thermalMapHeight}
                            heatmapVideoUrl={activeStimulus.heatmapVideoUrl}
                            overlayOnlyUrl={activeStimulus.overlayOnlyUrl}
                            gridMetadata={activeStimulus.gridMetadata}
                            headerExtra={
                                <button
                                    type="button"
                                    onClick={() => setIsPromptOpen(true)}
                                    className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-md transition-colors bg-gray-50 text-gray-600 hover:bg-gray-100 border border-gray-200"
                                    title="Edit analysis criteria"
                                >
                                    <Settings2 className="w-3.5 h-3.5 shrink-0" />
                                    <span className="text-gray-500">Criteria</span>
                                    <span className="max-w-[180px] truncate rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                                        {activeCriteriaLabel}
                                    </span>
                                </button>
                            }
                        />

                    </div>
                ) : (
                    <div className="bg-white rounded-lg shadow-sm border border-gray-100 p-6">
                        <h2 className="text-lg font-semibold text-gray-900 mb-1">Stimulus Images</h2>
                        <p className="text-sm text-gray-500 mb-4">
                            Upload one or more images to analyze with the Attention Prediction algorithm.
                        </p>
                        <FileUploadAdvanced
                            label="Add Stimulus Images or Videos"
                            acceptedFormats={['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime']}
                            maxSizeMB={50}
                            multiple
                            files={[]}
                            onFilesChange={handleFilesChange}
                            researchId={research.id}
                            onUploadStart={() => setIsUploading(true)}
                            onUploadComplete={() => setIsUploading(false)}
                            onUploadError={() => setIsUploading(false)}
                            disabled={isUploading || isProcessing}
                        />
                        <LocalVideoPicker onSelect={(file) => void handleAddLocalVideo(file)} disabled={isUploading || isProcessing} />
                    </div>
                )}

                {/* Upload Modal */}
                {showUploadModal && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
                        <div className="bg-white rounded-xl shadow-xl w-full max-w-lg p-6">
                            <div className="flex items-center justify-between mb-4">
                                <h3 className="text-base font-semibold text-gray-900">Add Stimulus</h3>
                                <button
                                    onClick={() => setShowUploadModal(false)}
                                    className="p-1 text-gray-400 hover:text-gray-600 transition-colors"
                                >
                                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                                    </svg>
                                </button>
                            </div>
                            <FileUploadAdvanced
                                label="Upload images or videos"
                                acceptedFormats={['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime']}
                                maxSizeMB={50}
                                multiple
                                files={[]}
                                onFilesChange={(files) => { handleFilesChange(files); setShowUploadModal(false); }}
                                researchId={research.id}
                                onUploadStart={() => setIsUploading(true)}
                                onUploadComplete={() => setIsUploading(false)}
                                onUploadError={() => setIsUploading(false)}
                                disabled={isUploading || isProcessing}
                            />
                            <LocalVideoPicker onSelect={(file) => void handleAddLocalVideo(file)} disabled={isUploading || isProcessing} />
                        </div>
                    </div>
                )}
            </div>

            {/* Right: AI Analysis panel (collapsible drawer) */}
            {showAiPanel && (
                <div className="flex flex-shrink-0 h-full">
                    {/* Collapse toggle strip */}
                    <button
                        onClick={() => setAiPanelOpen(prev => !prev)}
                        className="w-8 flex flex-col items-center justify-center gap-2 bg-slate-50 border-l border-gray-200 hover:bg-slate-100 transition-colors flex-shrink-0"
                        title={aiPanelOpen ? 'Collapse AI panel' : 'Expand AI panel'}
                    >
                        {aiPanelOpen ? (
                            <PanelRightClose className="h-4 w-4 text-slate-500" />
                        ) : (
                            <>
                                <PanelRightOpen className="h-4 w-4 text-slate-500" />
                                <Sparkles className="h-3.5 w-3.5 text-blue-500" />
                                <span className="text-[10px] text-slate-500 font-medium [writing-mode:vertical-lr] rotate-180">
                                    AI Analysis
                                </span>
                            </>
                        )}
                    </button>

                    {/* Panel content */}
                    {aiPanelOpen && (
                        <div className="w-[420px] border-l border-gray-200 bg-white overflow-y-auto">
                            <AiAnalysisPanel
                                analysis={isLegacyStimulus ? null : (aiAnalysis ?? null)}
                                isAnalyzing={isProcessing}
                                onAnalyze={() => activeStimulus && runAnalysis(activeStimulus.mediaId, liveAois)}
                                onImportAois={(aois) => setPendingImportAois(aois)}
                                hasHeatmap={hasHeatmapOrVideo}
                                hasAois={Boolean(liveAois.length || activeStimulus?.aoiSkipped)}
                                manualAois={liveAois}
                                isLegacyFlow={isLegacyStimulus}
                                criteriaLabel={activeCriteriaLabel}
                                hasCriteria={hasCriteriaConfigured}
                                onOpenCriteria={() => setIsPromptOpen(true)}
                                onFocusAoiEditor={() => setWorkflowFocusTab('aoi-editor')}
                                onRunPrediction={() => {
                                    if (!activeStimulus) return;
                                    if (activeStimulus.isVideo) {
                                        const videoUrl = activeStimulus.url.startsWith('http') ? activeStimulus.url : resolveMediaUrl(activeStimulus.url);
                                        void processVideoStimulus(activeStimulus, videoUrl, liveAois);
                                    } else {
                                        void runPrediction(activeStimulus.mediaId, liveAois);
                                    }
                                }}
                                isPredicting={isPredicting}
                                predictElapsed={predictElapsed}
                                canRunPrediction={canRunPrediction}
                                analyzeElapsed={analyzeElapsed}
                                aoiSkipped={Boolean(activeStimulus?.aoiSkipped)}
                            />
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};
