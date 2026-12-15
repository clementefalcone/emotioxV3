import type { ManualAOI } from '../../types/attentionPrediction.types';

interface ManualAoiOutlineProps {
    aoi: ManualAOI;
    color: string;
}

export const ManualAoiOutline = ({ aoi, color }: ManualAoiOutlineProps) => (
    <div
        className="absolute pointer-events-none border-2 rounded-sm"
        style={{
            left: `${aoi.x}%`, top: `${aoi.y}%`,
            width: `${aoi.width}%`, height: `${aoi.height}%`,
            borderColor: color, backgroundColor: `${color}22`,
        }}
    />
);
