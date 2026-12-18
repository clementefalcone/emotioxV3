import { useMemo } from 'react';
import type { EyeTrackingAOI } from '../../../services/analytics.service';
import { comparePredictionWithGaze, sharePercentInBox, type PercentPoint } from './predictionAgreement';
import { buildProjectionGrid, projectEmotionInBox, scoreRealEmotion } from '../../../utils/emotionalProjection';
import { EmotionalProjectionBadge } from '../../research/EmotionalProjectionBadge';

const AGREEMENT_LEVELS = [
  { minCorrelation: 0.6, label: 'Alta', className: 'text-emerald-700 bg-emerald-50' },
  { minCorrelation: 0.3, label: 'Media', className: 'text-amber-700 bg-amber-50' },
  { minCorrelation: -Infinity, label: 'Baja', className: 'text-red-700 bg-red-50' },
];

const levelFor = (correlation: number) =>
  AGREEMENT_LEVELS.find(level => correlation >= level.minCorrelation) ?? AGREEMENT_LEVELS[AGREEMENT_LEVELS.length - 1];

const MetricTile = ({ label, value, hint }: { label: string; value: string; hint: string }) => (
  <div className="flex-1 min-w-[140px] rounded-lg border border-gray-200 bg-white p-3">
    <p className="text-xs text-gray-500">{label}</p>
    <p className="text-lg font-semibold text-gray-900">{value}</p>
    <p className="text-[11px] text-gray-400">{hint}</p>
  </div>
);

export const PredictionAgreementPanel = ({
  predicted,
  fixations,
  aois,
}: {
  predicted: PercentPoint[];
  fixations: PercentPoint[];
  aois: EyeTrackingAOI[];
}) => {
  const agreement = useMemo(() => comparePredictionWithGaze(predicted, fixations), [predicted, fixations]);
  const level = levelFor(agreement.correlation);
  const projectionGrid = useMemo(() => buildProjectionGrid(predicted), [predicted]);

  return (
    <div className="mt-5 rounded-lg border border-gray-200 bg-gray-50 p-4">
      <div className="flex items-center justify-between mb-3">
        <h4 className="text-sm font-semibold text-gray-900">Predicción vs mirada real</h4>
        <span className={`text-xs font-medium px-2 py-0.5 rounded ${level.className}`}>Coincidencia {level.label}</span>
      </div>
      <div className="flex flex-wrap gap-3">
        <MetricTile label="Correlación (CC)" value={agreement.correlation.toFixed(2)} hint="-1 a 1 · más alto, más parecidos" />
        <MetricTile label="NSS" value={agreement.nss.toFixed(2)} hint="Sobre 1 · la predicción acierta las fijaciones" />
        <MetricTile label="Divergencia KL" value={agreement.klDivergence.toFixed(2)} hint="0 = iguales · más bajo, mejor" />
      </div>
      {aois.length > 0 && (
        <table className="w-full mt-4 text-sm">
          <thead>
            <tr className="text-xs text-gray-500 text-left">
              <th className="font-medium py-1">Zona</th>
              <th className="font-medium py-1 text-right">Predicho</th>
              <th className="font-medium py-1 text-right">Real</th>
              <th className="font-medium py-1 text-right">Diferencia</th>
              <th className="font-medium py-1 text-right">Proyección emocional</th>
              <th className="font-medium py-1 text-right">Sensación real</th>
            </tr>
          </thead>
          <tbody>
            {aois.map(aoi => {
              const predictedShare = sharePercentInBox(predicted, aoi);
              const realShare = Math.round(aoi.dwellTimePercent);
              const difference = realShare - predictedShare;
              return (
                <tr key={aoi.id} className="border-t border-gray-200">
                  <td className="py-1.5 text-gray-900">{aoi.label}</td>
                  <td className="py-1.5 text-right text-gray-600">{predictedShare}%</td>
                  <td className="py-1.5 text-right text-gray-600">{realShare}%</td>
                  <td className={`py-1.5 text-right font-medium ${difference >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                    {difference > 0 ? '+' : ''}{difference} pts
                  </td>
                  <td className="py-1.5 text-right">
                    <EmotionalProjectionBadge score={projectEmotionInBox(projectionGrid, aoi)} kind="projected" />
                  </td>
                  <td className="py-1.5 text-right">
                    <EmotionalProjectionBadge score={scoreRealEmotion(aoi.emotionDistribution)} kind="real" />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
};
