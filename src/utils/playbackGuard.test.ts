import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installPlaybackGuard, isPausedByGuard } from './playbackGuard';

// jsdom has no media engine — `play()`/`pause()` are stubs that only report
// "not implemented" — so the elements below carry their own: they keep a paused
// flag (which is what the guard reads) and fire the events a real element
// would, on the document the guard listens to.
type MediaStub = HTMLMediaElement & { paused: boolean };

// `playing` puts an element on air without an event: the state a file is in
// when the test starts, before anything claims the page.
const media = ({
    muted = false,
    volume = 1,
    playing = false,
    group,
    ignore = false,
}: {
    muted?: boolean;
    volume?: number;
    playing?: boolean;
    group?: string;
    ignore?: boolean;
} = {}): MediaStub => {
    const el = document.createElement('audio') as MediaStub;
    el.muted = muted;
    el.volume = volume;
    let paused = !playing;
    Object.defineProperty(el, 'paused', { get: () => paused });
    el.play = vi.fn(() => {
        paused = false;
        el.dispatchEvent(new Event('play'));
        return Promise.resolve();
    });
    el.pause = vi.fn(() => {
        paused = true;
        el.dispatchEvent(new Event('pause'));
    });
    if (group) {
        el.setAttribute('data-playback-group', group);
    }
    if (ignore) {
        el.setAttribute('data-playback-ignore', '');
    }
    document.body.appendChild(el);
    return el;
};

const elements: MediaStub[] = [];
const player = (opts?: Parameters<typeof media>[0]) => {
    const el = media(opts);
    elements.push(el);
    return el;
};

beforeEach(() => {
    installPlaybackGuard();
});

afterEach(() => {
    elements.splice(0).forEach((el) => el.remove());
});

describe('playback guard', () => {
    it('pauses what was playing when something else starts', () => {
        const first = player({ playing: true });
        const second = player();
        second.play();
        expect(first.paused).toBe(true);
        expect(second.paused).toBe(false);
    });

    it('takes the page from a muted video just the same', () => {
        const silent = player({ playing: true, muted: true });
        const audible = player();
        audible.play();
        expect(silent.paused).toBe(true);
    });

    it('claims for a muted video as well — sound is not the point', () => {
        const silent = player({ muted: true });
        const audible = player({ playing: true });
        silent.play();
        expect(audible.paused).toBe(true);
        expect(silent.paused).toBe(false);
    });

    it('lets the two halves of a compare play together', () => {
        const a = player({ group: 'compare' });
        const b = player({ group: 'compare' });
        a.play();
        b.play();
        expect(a.paused).toBe(false);
        expect(b.paused).toBe(false);
    });

    it('takes a whole compare down when an outsider plays', () => {
        const a = player({ playing: true, group: 'compare' });
        const b = player({ playing: true, group: 'compare' });
        player().play();
        expect(a.paused).toBe(true);
        expect(b.paused).toBe(true);
    });

    it('keeps the UI blips out of it, both ways', () => {
        const blip = player({ ignore: true });
        const audible = player({ playing: true });
        blip.play();
        expect(audible.paused).toBe(false);
        audible.play();
        blip.play();
        expect(audible.paused).toBe(false);
        expect(blip.paused).toBe(false);
    });

    it('does not hush a blip that is already going', () => {
        const blip = player({ ignore: true, playing: true });
        player().play();
        expect(blip.paused).toBe(false);
    });

    it('marks the pause it made, and drops the mark on the next play', () => {
        const first = player({ playing: true });
        const second = player();
        second.play();
        expect(isPausedByGuard(first)).toBe(true);
        expect(isPausedByGuard(second)).toBe(false);
        first.play();
        expect(isPausedByGuard(first)).toBe(false);
    });
});