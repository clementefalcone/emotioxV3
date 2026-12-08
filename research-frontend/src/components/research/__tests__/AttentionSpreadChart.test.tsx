import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AttentionSpreadChart } from '../AttentionSpreadChart';

const withHotCells = (hotCells: number[]): number[] => Array.from({ length: 196 }, (_, cell) => (hotCells.includes(cell) ? 255 : 0));

const grid = {
    version: 'attention-grid-v1' as const,
    durationS: 100,
    intervalS: 1,
    gridSize: 14 as const,
    frames: [{ t: 10, v: withHotCells([0]) }, { t: 90, v: withHotCells([0, 50, 100]) }],
};

const renderChart = () => {
    const onSeek = vi.fn();
    render(<AttentionSpreadChart grid={grid} currentTime={0} onSeek={onSeek} />);
    const plot = screen.getByTestId('attention-spread-chart').querySelector('.cursor-pointer') as HTMLElement;
    plot.getBoundingClientRect = () => ({ left: 0, width: 200, top: 0, height: 72, right: 200, bottom: 72, x: 0, y: 0, toJSON: () => ({}) });
    return { onSeek, plot };
};

describe('AttentionSpreadChart', () => {
    it('labels the metric as an estimate, not a measured emotion', () => {
        renderChart();
        expect(screen.getByText('Estimated from the stimulus, not a measured emotion')).toBeTruthy();
    });

    it('shows the nearest moment on hover', () => {
        const { plot } = renderChart();
        fireEvent.mouseMove(plot, { clientX: 180 });
        expect(screen.getByText('3 salient regions')).toBeTruthy();
    });

    it('seeks the video to the clicked time', () => {
        const { onSeek, plot } = renderChart();
        fireEvent.click(plot, { clientX: 50 });
        expect(onSeek).toHaveBeenCalledWith(25);
    });
});
