import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LocalVideoAttentionCard } from '../LocalVideoAttentionCard';
import { rememberLocalVideo } from '../../../utils/localVideoRegistry';

const renderCard = (mediaId: string) => render(
    <LocalVideoAttentionCard
        researchId="r1"
        mediaId={mediaId}
        name="long.mp4"
        attentionGridUrl="/api/media/research/r1/attention-grid_x.json"
        attentionGridMeta={{ durationS: 40, intervalS: 1, frameCount: 40 }}
        isDeleting={false}
        onDelete={vi.fn()}
        onGridStored={vi.fn()}
        renderViewer={(videoUrl) => <p>viewer for {videoUrl}</p>}
    />,
);

describe('LocalVideoAttentionCard', () => {
    it('hands the selected local file to the shared viewer', () => {
        vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:long', revokeObjectURL: vi.fn() }));
        rememberLocalVideo('selected', new File(['x'], 'long.mp4', { type: 'video/mp4' }));
        renderCard('selected');
        expect(screen.getByText('viewer for blob:long')).toBeTruthy();
    });

    it('asks for the file before showing the viewer', () => {
        renderCard('not-selected');
        expect(screen.queryByText(/viewer for/)).toBeNull();
        expect(screen.getByText(/Select "long.mp4" from this computer to see it with zones and AI analysis/)).toBeTruthy();
    });
});
