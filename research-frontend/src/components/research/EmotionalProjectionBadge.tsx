import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../../lib/utils';
import { toneForScore } from '../../utils/emotionalProjection';

type EmotionScoreKind = 'projected' | 'real';

const TIP_MAX_HEIGHT_PX = 240;

const EXPLANATIONS: Record<EmotionScoreKind, { title: string; formula: string; body: string[] }> = {
    projected: {
        title: 'Proyección emocional',
        formula: '100 × (2 × área saliente − 1)',
        body: [
            'Área saliente: fracción de la zona con saliencia ≥ 50 % de su punto más atractivo.',
            'Atención repartida en varias regiones se asocia a valencia alta y baja activación; un foco único dominante, a valencia baja y alta activación (Yaragoppa & Siddharth, 2025).',
            'Rango −100 (intensa y activadora) a +100 (agradable y calma). Es una aproximación, no una medición.',
        ],
    },
    real: {
        title: 'Sensación emocional real',
        formula: '((alegría − negativas) / (alegría + negativas)) × 100',
        body: [
            'Emociones detectadas por cámara mientras los participantes miraban la zona.',
            'Negativas: tristeza, ira, asco y miedo. Sorpresa y neutral se excluyen.',
            'Rango −100 (todo negativo) a +100 (todo positivo).',
        ],
    },
};

export const EmotionalProjectionBadge = ({ score, kind }: { score: number | null; kind: EmotionScoreKind }) => {
    const anchorRef = useRef<HTMLSpanElement>(null);
    const [tipPosition, setTipPosition] = useState<{ top?: number; bottom?: number; left: number } | null>(null);
    const explanation = EXPLANATIONS[kind];
    const tone = score === null ? null : toneForScore(score);

    const showTip = (): void => {
        if (!anchorRef.current) return;
        const rect = anchorRef.current.getBoundingClientRect();
        const left = Math.max(8, Math.min(rect.left, window.innerWidth - 296));
        const fitsBelow = window.innerHeight - rect.bottom > TIP_MAX_HEIGHT_PX;
        setTipPosition(fitsBelow ? { top: rect.bottom + 6, left } : { bottom: window.innerHeight - rect.top + 6, left });
    };

    return (
        <>
            <span
                ref={anchorRef}
                className={cn('inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[11px] font-semibold cursor-help', tone?.className ?? 'text-gray-400 bg-gray-50 border-gray-200')}
                onMouseEnter={showTip}
                onMouseLeave={() => setTipPosition(null)}
            >
                {score === null ? 'Sin datos' : `${score > 0 ? '+' : ''}${score}`}
            </span>
            {tipPosition && createPortal(
                <div
                    className="fixed w-72 p-3 bg-gray-900 text-white text-[11px] leading-relaxed rounded-lg shadow-lg z-[9999] pointer-events-none"
                    style={tipPosition}
                >
                    <p className="font-semibold mb-1">{explanation.title}{tone ? ` · ${tone.label}` : ''}</p>
                    <p className="font-mono text-[10px] mb-2">{explanation.formula}</p>
                    {explanation.body.map(line => <p key={line} className="mb-1 text-gray-300">{line}</p>)}
                </div>,
                document.body,
            )}
        </>
    );
};
