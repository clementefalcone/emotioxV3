import { useEffect, useState } from 'react';
import { resolveMediaUrl } from '../services/media.service';
import type { AttentionGrid } from '../utils/videoAttentionGrid';

export const useAttentionGrid = (attentionGridUrl: string | undefined): { grid: AttentionGrid | null; loadError: string | null } => {
    const [grid, setGrid] = useState<AttentionGrid | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    useEffect(() => {
        setGrid(null);
        setLoadError(null);
        if (!attentionGridUrl) return;
        const controller = new AbortController();
        const gridUrl = resolveMediaUrl(attentionGridUrl);
        fetch(gridUrl, { signal: controller.signal })
            .then(async (response) => {
                if (!response.ok) throw new Error(`Attention grid ${gridUrl} returned HTTP ${response.status}`);
                setGrid(await response.json() as AttentionGrid);
            })
            .catch((error: unknown) => {
                if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : String(error));
            });
        return () => controller.abort();
    }, [attentionGridUrl]);
    return { grid, loadError };
};
