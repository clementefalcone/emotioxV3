import { describe, expect, it } from 'vitest';
import { buildAttentionLayerPreset } from '../attentionPrediction.utils';

const fullContext = {
    hasHeatmap: true,
    hasGazeRoutes: true,
    hasManualAois: true,
    hasAutoAois: true,
};

describe('attentionPrediction P6 — composite visualization', () => {
    // The Original tab shows the bare stimulus: every overlay off, regardless of
    // what data exists. Composite views live on the Gaze Paths tab below.
    it('disables every overlay on Original tab', () => {
        expect(buildAttentionLayerPreset('original', fullContext)).toEqual({
            heatmap: false,
            aiAois: false,
            manualAois: false,
            gaze: false,
        });
    });

    it('enables composite overlays on Gaze Paths tab', () => {
        expect(buildAttentionLayerPreset('gaze-paths', fullContext)).toEqual({
            heatmap: true,
            aiAois: true,
            manualAois: true,
            gaze: true,
        });
    });

    it('shows the heatmap with the manual zones on the Heatmap tab', () => {
        expect(buildAttentionLayerPreset('heatmap', fullContext)).toEqual({
            heatmap: true,
            aiAois: false,
            manualAois: true,
            gaze: false,
        });
    });

    it('keeps AOI Editor focused on manual zones', () => {
        expect(buildAttentionLayerPreset('aoi-editor', fullContext)).toEqual({
            heatmap: true,
            aiAois: false,
            manualAois: true,
            gaze: false,
        });
    });

    it('disables unavailable overlays on Original tab', () => {
        expect(buildAttentionLayerPreset('original', {
            hasHeatmap: false,
            hasGazeRoutes: false,
            hasManualAois: false,
            hasAutoAois: false,
        })).toEqual({
            heatmap: false,
            aiAois: false,
            manualAois: false,
            gaze: false,
        });
    });
});
