import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AiAnalysisPanel } from '../AiAnalysisPanel';
import type { AiAnalysisResult } from '../../../types/aiAnalysis.types';

const baseAnalysis: AiAnalysisResult = {
    context: { type: 'other', description: 'Lámina de resultados' },
    confidence: 80,
    attentionScore: 70,
    attentionScoreLabel: 'High',
    autoAois: [],
    attentionFlow: { entryPoint: 'Título', exitPoint: 'Pie', leakAreas: [], flowPath: [], summary: 'Flujo' },
    gazePath: [],
    neuroInsights: [],
    methodology: 'test',
    analyzedAt: '2026-12-08T19:15:34.997Z',
};

const renderPanel = (analysis: AiAnalysisResult) => render(
    <AiAnalysisPanel analysis={analysis} isAnalyzing={false} onAnalyze={vi.fn()} onImportAois={vi.fn()} hasHeatmap hasAois hasCriteria />,
);

describe('AiAnalysisPanel video attention', () => {
    it('shows video attention moments as a hypothesis', () => {
        renderPanel({
            ...baseAnalysis,
            videoAttention: {
                summary: 'La atención se reparte en las láminas de resultados.',
                moments: [{ startS: 180, endS: 199.6, pattern: 'distributed', interpretation: 'Tres opciones compiten.' }],
            },
        });
        expect(screen.getByText('3:00–3:19 · Atención repartida')).toBeTruthy();
        expect(screen.getByText('Hipótesis estimada desde el estímulo, no una medición de emoción.')).toBeTruthy();
    });

    it('omits the section for images', () => {
        renderPanel(baseAnalysis);
        expect(screen.queryByText('Atención a lo largo del video')).toBeNull();
    });
});
