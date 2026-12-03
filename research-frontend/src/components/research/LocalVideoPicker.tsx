import type { ChangeEvent } from 'react';
import { Film } from 'lucide-react';

interface LocalVideoPickerProps {
    onSelect: (file: File) => void;
    disabled: boolean;
}

export const LocalVideoPicker = ({ onSelect, disabled }: LocalVideoPickerProps) => {
    const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (file) onSelect(file);
        event.target.value = '';
    };

    return (
        <label className="mt-4 flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-gray-300 px-4 py-3 text-sm text-gray-600 hover:bg-gray-50">
            <Film className="h-5 w-5 shrink-0 text-gray-400" />
            <span>
                <span className="font-medium text-gray-800">Long video (any size)</span>
                <span className="block text-xs text-gray-500">Processed on this computer. Only the heatmap data is uploaded.</span>
            </span>
            <input type="file" accept="video/*" className="hidden" onChange={handleChange} disabled={disabled} />
        </label>
    );
};
