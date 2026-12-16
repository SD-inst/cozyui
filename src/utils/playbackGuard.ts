// One file at a time.
//
// Media is scattered all over the app — the result panel of every tab, the
// history panel, the compare dialog, the previews of the uploaded files — and
// nothing ties them together: a video left playing on another tab keeps going
// while the file that has just been generated starts, and where that other file
// is playing is not always on screen. So every element that starts playing
// claims the page, and everything else that is playing is paused — sound or no
// sound, a muted video is still a video being played.
//
// It is a document-level listener rather than a hook wrapped around each
// element: media is rendered from a dozen components, some of them inside
// portals (the lightbox), and one listener sees all of them without a component
// having to opt in. Two attributes are left for a component to say something
// the listener cannot know: `data-playback-group` puts elements in the same
// claim, so they are exempt from each other (the compare dialog plays its two
// candidates side by side), and `data-playback-ignore` keeps an element out of
// it altogether — the short UI blips and the looping model previews are chrome,
// not playback.

const GROUP_ATTR = 'data-playback-group';
const IGNORE_ATTR = 'data-playback-ignore';

// The elements this guard paused, until one of them plays again. A component
// that mirrors play/pause between its own elements has to tell a pause it was
// handed from one the user made — mirror the guard's pause and the pair starts
// playing again by itself, and takes the page back from whoever claimed it.
const pausedByGuard = new WeakSet<HTMLMediaElement>();

export const isPausedByGuard = (el: HTMLMediaElement) =>
    pausedByGuard.has(el);

// `HTMLAudioElement` extends `HTMLMediaElement`, so one test covers both.
const isMedia = (target: EventTarget | null): target is HTMLMediaElement =>
    target instanceof HTMLMediaElement;

const hasAttr = (el: HTMLMediaElement, attr: string) =>
    !!el.closest(`[${attr}]`);

const groupOf = (el: HTMLMediaElement) =>
    el.closest(`[${GROUP_ATTR}]`)?.getAttribute(GROUP_ATTR) ?? null;

const claim = (el: HTMLMediaElement) => {
    if (hasAttr(el, IGNORE_ATTR)) {
        return;
    }
    pausedByGuard.delete(el);
    const group = groupOf(el);
    document.querySelectorAll('video, audio').forEach((node) => {
        const other = node as HTMLMediaElement;
        if (other === el || other.paused || hasAttr(other, IGNORE_ATTR)) {
            return;
        }
        // Members of one claim are exempt from each other — but an outsider
        // still takes the whole claim down, which is what stops a mirrored
        // pause from resurrecting the other half of a pair.
        if (group !== null && groupOf(other) === group) {
            return;
        }
        pausedByGuard.add(other);
        other.pause();
    });
};

let installed = false;

// `play` does not bubble, so it is caught on the way down — a capturing
// listener on the document sees every media element of the page, portals
// included. Every playback path arrives here: the native controls, an
// `autoPlay` attribute, and the `play()` a component calls itself.
export const installPlaybackGuard = () => {
    if (installed) {
        return;
    }
    installed = true;
    document.addEventListener(
        'play',
        (e) => {
            if (isMedia(e.target)) {
                claim(e.target);
            }
        },
        true,
    );
};