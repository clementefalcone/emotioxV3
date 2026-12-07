import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AoiTimelineBar, type AoiTimelineRow } from '../AoiTimelineBar';
import type { AoiTimeRange } from '../../../types/attentionPrediction.types';

const makeRow = (id: string, label: string, timeRanges?: AoiTimeRange[]): AoiTimelineRow => ({
    aoi: { id, label, x: 0, y: 0, width: 50, height: 50, source: 'manual', ...(timeRanges ? { timeRanges } : {}) },
    color: '#3B82F6',
});

const renderBar = (rows: AoiTimelineRow[], overrides: Partial<Parameters<typeof AoiTimelineBar>[0]> = {}) => {
    const props = {
        rows,
        videoUrl: 'https://emotio.cx/video.mp4',
        durationS: 30,
        currentTime: 0,
        isPlaying: false,
        selectedAoiId: null,
        onSeek: vi.fn(),
        onTogglePlay: vi.fn(),
        onSelect: vi.fn(),
        onRangesChange: vi.fn(),
        ...overrides,
    };
    const view = render(<AoiTimelineBar {...props} />);
    return { ...view, props };
};

const mockTrackWidth = (element: HTMLElement): void => {
    element.getBoundingClientRect = () => ({ left: 0, width: 300, top: 0, height: 20, right: 300, bottom: 20, x: 0, y: 0, toJSON: () => ({}) });
};

describe('AoiTimelineBar', () => {
    it('renders nothing until the video duration is known', () => {
        const { container } = renderBar([makeRow('a', 'Zone A')], { durationS: 0 });
        expect(container.firstChild).toBeNull();
    });

    it('shows playback controls and thumbnails even without AOIs', () => {
        renderBar([]);
        expect(screen.getByTitle('Play')).toBeTruthy();
        expect(screen.getByTestId('aoi-timeline-thumbnails').querySelectorAll('video')).toHaveLength(12);
    });

    it('renders one segment per time range', () => {
        renderBar([makeRow('a', 'Logo', [{ startTime: 0, endTime: 2 }, { startTime: 10, endTime: 12 }]), makeRow('b', 'CTA')]);
        expect(screen.getByText('Logo')).toBeTruthy();
        expect(screen.getByTestId('aoi-track-a').querySelectorAll('[title*="–"]')).toHaveLength(2);
        expect(screen.getByTestId('aoi-track-b').querySelectorAll('[title*="–"]')).toHaveLength(1);
    });

    it('adds a 2s range on double-click of an empty spot', () => {
        const { props } = renderBar([makeRow('a', 'Logo', [{ startTime: 0, endTime: 2 }])]);
        mockTrackWidth(screen.getByTestId('aoi-timeline-scrubber'));
        fireEvent.doubleClick(screen.getByTestId('aoi-track-a'), { clientX: 100 });
        expect(props.onRangesChange).toHaveBeenCalledWith('a', [{ startTime: 0, endTime: 2 }, { startTime: 10, endTime: 12 }]);
    });

    it('removes a range from its delete button', () => {
        const { props } = renderBar([makeRow('a', 'Logo', [{ startTime: 0, endTime: 2 }, { startTime: 10, endTime: 12 }])]);
        fireEvent.click(screen.getAllByTitle('Remove time range')[0]);
        expect(props.onRangesChange).toHaveBeenCalledWith('a', [{ startTime: 10, endTime: 12 }]);
    });

    it('seeks when clicking the scrubber or a thumbnail', () => {
        const { props } = renderBar([]);
        const scrubber = screen.getByTestId('aoi-timeline-scrubber');
        mockTrackWidth(scrubber);
        fireEvent.mouseDown(scrubber, { clientX: 150 });
        expect(props.onSeek).toHaveBeenCalledWith(15);
        fireEvent.click(screen.getByTestId('aoi-timeline-thumbnails').querySelectorAll('button')[0]);
        expect(props.onSeek).toHaveBeenCalledWith(1.25);
    });

    it('drags a range edge within its limits', () => {
        const { props } = renderBar([makeRow('a', 'Logo', [{ startTime: 0, endTime: 2 }])]);
        mockTrackWidth(screen.getByTestId('aoi-timeline-scrubber'));
        const segment = screen.getByTestId('aoi-track-a').querySelector('[title*="–"]') as HTMLElement;
        fireEvent.mouseDown(segment.children[1]);
        fireEvent.mouseMove(window, { clientX: 50 });
        fireEvent.mouseUp(window);
        expect(props.onRangesChange).toHaveBeenCalledWith('a', [{ startTime: 0, endTime: 5 }]);
    });
});
