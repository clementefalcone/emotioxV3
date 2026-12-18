import { buildSaliencyGrid, cellsInsideBox, type PercentBox, type PercentPoint, type SaliencyGrid } from './saliencyGrid';

const PROJECTION_GRID_SIZE = 64;
const PROJECTION_SIGMA_PERCENT = 2.5;
const SALIENT_SHARE_OF_PEAK = 0.5;

const POSITIVE_EMOTIONS = ['joy'] as const;
const NEGATIVE_EMOTIONS = ['sadness', 'anger', 'disgust', 'fear'] as const;

export interface EmotionalTone {
    minScore: number;
    label: string;
    className: string;
}

const EMOTIONAL_TONES: EmotionalTone[] = [
    { minScore: 33, label: 'Agradable y calma', className: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
    { minScore: -32, label: 'Neutra', className: 'text-gray-700 bg-gray-50 border-gray-200' },
    { minScore: -Infinity, label: 'Intensa y activadora', className: 'text-red-700 bg-red-50 border-red-200' },
];

export const toneForScore = (score: number): EmotionalTone =>
    EMOTIONAL_TONES.find(tone => score >= tone.minScore) ?? EMOTIONAL_TONES[EMOTIONAL_TONES.length - 1];

export const buildProjectionGrid = (points: PercentPoint[]): SaliencyGrid =>
    buildSaliencyGrid(points, PROJECTION_GRID_SIZE, PROJECTION_SIGMA_PERCENT);

export const projectEmotionInBox = (grid: SaliencyGrid, box: PercentBox): number | null => {
    const values = cellsInsideBox(grid, box);
    const peak = Math.max(0, ...values);
    if (peak <= 0) return null;
    const salientArea = values.filter(value => value >= SALIENT_SHARE_OF_PEAK * peak).length / values.length;
    return Math.round(100 * (2 * salientArea - 1));
};

export const scoreRealEmotion = (distribution: Partial<Record<string, number>> | undefined): number | null => {
    if (!distribution) return null;
    const sumOf = (emotions: readonly string[]) => emotions.reduce((sum, emotion) => sum + (distribution[emotion] ?? 0), 0);
    const positive = sumOf(POSITIVE_EMOTIONS);
    const negative = sumOf(NEGATIVE_EMOTIONS);
    if (positive + negative === 0) return null;
    return Math.round(((positive - negative) / (positive + negative)) * 100);
};
