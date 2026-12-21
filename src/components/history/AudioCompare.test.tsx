import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AudioCompare } from './AudioCompare';

const renderCompare = () => {
    const view = render(<AudioCompare urls={['a.mp3', 'b.mp3']} />);
    const audios = view.container.querySelectorAll('audio');
    expect(audios).toHaveLength(2);
    return { ...view, audios };
};

const expectMuted = (
    audios: NodeListOf<HTMLAudioElement>,
    expected: [boolean, boolean],
) => {
    expect(audios[0].muted).toBe(expected[0]);
    expect(audios[1].muted).toBe(expected[1]);
};

describe('AudioCompare', () => {
    it('renders both audio candidates with only A audible initially', () => {
        const { audios } = renderCompare();
        expect(audios[0]).toHaveAttribute('src', 'a.mp3');
        expect(audios[1]).toHaveAttribute('src', 'b.mp3');
        expectMuted(audios, [false, true]);
    });

    it('switches the audible candidate with Tab', () => {
        const { audios } = renderCompare();
        fireEvent.keyDown(audios[0], { key: 'Tab' });
        expectMuted(audios, [true, false]);
        fireEvent.keyDown(audios[0], { key: 'Tab' });
        expectMuted(audios, [false, true]);
    });

    it('allows both candidates to be unmuted independently', () => {
        const { audios } = renderCompare();
        fireEvent.click(screen.getByRole('button', { name: 'Unmute B' }));
        expectMuted(audios, [false, false]);
        fireEvent.click(screen.getByRole('button', { name: 'Mute A' }));
        expectMuted(audios, [true, false]);
        fireEvent.click(screen.getByRole('button', { name: 'Unmute A' }));
        expectMuted(audios, [false, false]);
    });

    it('keeps Tab switching after a manual unmute of both tracks', () => {
        const { audios } = renderCompare();
        fireEvent.click(screen.getByRole('button', { name: 'Unmute B' }));
        expectMuted(audios, [false, false]);
        fireEvent.keyDown(audios[1], { key: 'Tab' });
        expectMuted(audios, [false, true]);
    });

    it('shows a tooltip for the speaker buttons', async () => {
        renderCompare();
        const button = screen.getByRole('button', { name: 'Unmute B' });
        fireEvent.mouseOver(button);
        expect(await screen.findByRole('tooltip')).toHaveTextContent('Unmute B');
    });

    it('mirrors play, pause and seeking between the candidates', () => {
        const { audios } = renderCompare();
        audios.forEach((audio) => {
            audio.play = vi.fn().mockResolvedValue(undefined);
            audio.pause = vi.fn();
        });

        fireEvent.play(audios[0]);
        expect(audios[1].play).toHaveBeenCalledOnce();

        fireEvent.pause(audios[0]);
        expect(audios[1].pause).toHaveBeenCalledOnce();

        audios[0].currentTime = 12;
        fireEvent.seeking(audios[0]);
        expect(audios[1].currentTime).toBe(12);
    });

    it('starts both candidates when both are ready', () => {
        const { audios } = renderCompare();
        audios.forEach((audio) => {
            audio.play = vi.fn().mockResolvedValue(undefined);
        });
        fireEvent.canPlay(audios[0]);
        fireEvent.canPlay(audios[1]);
        expect(audios[0].play).toHaveBeenCalled();
        expect(audios[1].play).toHaveBeenCalled();
    });
});
