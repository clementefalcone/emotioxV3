import type { ManualAOI } from '../../types/attentionPrediction.types';

interface ManualAoiOutlineProps {
    aoi: ManualAOI;
    color: string;
    percentage: number;
}

export const ManualAoiOutline = ({ aoi, color, percentage }: ManualAoiOutlineProps) => (
    <div
        className="absolute pointer-events-none border-2 rounded-sm"
        style={{
            left: `${aoi.x}%`, top: `${aoi.y}%`,
            width: `${aoi.width}%`, height: `${aoi.height}%`,
            borderColor: color, backgroundColor: `${color}22`,
        }}
    >
        <span
            className="absolute top-1 left-1 text-[10px] font-semibold px-1.5 py-0.5 rounded whitespace-nowrap"
            style={{ color: '#fff', backgroundColor: color }}
        >
            {aoi.label} — {percentage}%
        </span>
    </div>
);
