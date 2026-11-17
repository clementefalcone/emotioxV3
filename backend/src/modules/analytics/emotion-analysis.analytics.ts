/**
 * Emotion Analysis Analytics
 * Aggregates emotion data from standalone Emotion Analysis modules
 * (component_id = 'emotion-analysis').
 */

import pool from '../../config/database';
import {
    buildTimeline,
    computeMeanIntensity,
    countEmotions,
    emptyDistribution,
    isEmotionSample,
    mostFrequent,
    toPercentages,
    type EkmanEmotion,
    type EmotionSample,
    type MicroExpression,
} from './emotion-metrics';

interface StimulusEmotionResult {
    stimulusIndex: number;
    stimulusUrl: string;
    participantCount: number;
    totalSamples: number;
    dominantEmotion: EkmanEmotion;
    distribution: Record<EkmanEmotion, number>;
    meanIntensity: Record<EkmanEmotion, number>;
    avgConfidence: number;
    avgActionUnits: Record<string, number>;
    microExpressions: {
        total: number;
        briefCount: number;
        microCount: number;
        byEmotion: Record<string, number>;
    };
    timeline: ReturnType<typeof buildTimeline>;
}

interface StimulusBucket {
    url: string;
    participants: Set<string>;
    allSamples: EmotionSample[];
    allMicros: MicroExpression[];
}

export interface EmotionAnalysisResults {
    moduleId: string;
    moduleName: string;
    totalParticipants: number;
    totalSamples: number;
    stimuli: StimulusEmotionResult[];
}

export async function getEmotionAnalysisResults(researchId: string): Promise<EmotionAnalysisResults[]> {
    const result = await pool.query(
        `SELECT r.participant_id, r.module_id, r.value, m.name AS module_name
         FROM responses r
         JOIN modules m ON m.id = r.module_id
         WHERE r.research_id = ? AND r.component_id IN ('emotion-analysis', 'eye-tracking-data')
         ORDER BY r.created_at`,
        [researchId]
    );

    const moduleMap = new Map<string, { name: string; rows: Array<{ participant_id: string; value: unknown }> }>();

    for (const row of result.rows) {
        const r = row as { participant_id: string; module_id: string; value: unknown; module_name: string };
        if (!moduleMap.has(r.module_id)) {
            moduleMap.set(r.module_id, { name: r.module_name, rows: [] });
        }
        moduleMap.get(r.module_id)!.rows.push({ participant_id: r.participant_id, value: r.value });
    }

    const results: EmotionAnalysisResults[] = [];

    for (const [moduleId, { name, rows }] of moduleMap) {
        const stimuliMap = new Map<number, StimulusBucket>();

        for (const row of rows) {
            try {
                const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
                const payload = parsed as Record<string, unknown>;

                if (Array.isArray(payload.stimuli)) {
                    const stimuli = payload.stimuli as Array<{ stimulusIndex: number; stimulusUrl: string; emotionSamples?: EmotionSample[]; microExpressions?: MicroExpression[] }>;
                    for (const stim of stimuli) {
                        if (!stimuliMap.has(stim.stimulusIndex)) {
                            stimuliMap.set(stim.stimulusIndex, { url: stim.stimulusUrl, participants: new Set(), allSamples: [], allMicros: [] });
                        }
                        const entry = stimuliMap.get(stim.stimulusIndex)!;
                        entry.participants.add(row.participant_id);
                        entry.allSamples.push(...(stim.emotionSamples ?? []));
                        entry.allMicros.push(...(stim.microExpressions ?? []));
                    }
                } else if (Array.isArray(payload.emotions)) {
                    const stimIdx = 0;
                    if (!stimuliMap.has(stimIdx)) {
                        stimuliMap.set(stimIdx, { url: (payload.stimulusUrl as string) ?? '', participants: new Set(), allSamples: [], allMicros: [] });
                    }
                    const entry = stimuliMap.get(stimIdx)!;
                    entry.participants.add(row.participant_id);
                    entry.allSamples.push(...(payload.emotions as EmotionSample[]));
                    entry.allMicros.push(...((payload.microExpressions as MicroExpression[]) ?? []));
                }
            } catch { /* skip malformed */ }
        }

        const stimuliResults = Array.from(stimuliMap.entries())
            .sort((a, b) => a[0] - b[0])
            .map(([index, bucket]) => summarizeStimulus(index, bucket));

        results.push({
            moduleId,
            moduleName: name,
            totalParticipants: new Set(rows.map(r => r.participant_id)).size,
            totalSamples: stimuliResults.reduce((sum, s) => sum + s.totalSamples, 0),
            stimuli: stimuliResults,
        });
    }

    return results;
}

const roundTo3 = (value: number): number => Math.round(value * 1000) / 1000;

const averageActionUnits = (samples: EmotionSample[]): Record<string, number> => {
    const withUnits = samples.filter((sample) => sample.actionUnits);
    const sums: Record<string, number> = {};
    for (const sample of withUnits) {
        for (const [unit, value] of Object.entries(sample.actionUnits ?? {})) sums[unit] = (sums[unit] || 0) + value;
    }
    return Object.fromEntries(Object.entries(sums).map(([unit, sum]) => [unit, roundTo3(sum / withUnits.length)]));
};

const summarizeMicroExpressions = (micros: MicroExpression[]): StimulusEmotionResult['microExpressions'] => {
    const byEmotion: Record<string, number> = {};
    for (const micro of micros) byEmotion[micro.emotion] = (byEmotion[micro.emotion] || 0) + 1;
    const briefCount = micros.filter((micro) => micro.category === 'brief').length;
    return { total: micros.length, briefCount, microCount: micros.length - briefCount, byEmotion };
};

function summarizeStimulus(stimulusIndex: number, bucket: StimulusBucket): StimulusEmotionResult {
    const stimulusUrl = bucket.url;
    const participantCount = bucket.participants.size;
    const samples = bucket.allSamples.filter(isEmotionSample);
    if (samples.length === 0) {
        return {
            stimulusIndex,
            stimulusUrl,
            participantCount,
            totalSamples: 0,
            dominantEmotion: 'neutral',
            distribution: emptyDistribution(),
            meanIntensity: emptyDistribution(),
            avgConfidence: 0,
            avgActionUnits: {},
            microExpressions: { total: 0, briefCount: 0, microCount: 0, byEmotion: {} },
            timeline: [],
        };
    }
    const counts = countEmotions(samples);
    return {
        stimulusIndex,
        stimulusUrl,
        participantCount,
        totalSamples: samples.length,
        dominantEmotion: mostFrequent(counts),
        distribution: toPercentages(counts, samples.length),
        meanIntensity: computeMeanIntensity(samples),
        avgConfidence: roundTo3(samples.reduce((sum, sample) => sum + sample.confidence, 0) / samples.length),
        avgActionUnits: averageActionUnits(samples),
        microExpressions: summarizeMicroExpressions(bucket.allMicros),
        timeline: buildTimeline(samples),
    };
}
