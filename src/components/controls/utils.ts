import { RefObject } from 'react';

export const autoscrollSlotProps = (ref: RefObject<HTMLElement>) => ({
    transition: {
        onEntered: () => {
            ref.current?.scrollIntoView({
                behavior: 'smooth',
            });
        },
        timeout: 0,
    },
});

// The nearest ancestor that scrolls on its own. `visible` — what the page
// itself reports — is deliberately not a match.
const scrollableAncestor = (el: HTMLElement): HTMLElement | null => {
    for (let p = el.parentElement; p; p = p.parentElement) {
        if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) {
            return p;
        }
    }
    return null;
};

/**
 * Reveal an entry inside the box that scrolls on its own — the tag popup, which
 * is capped in height — and never past that box.
 *
 * `scrollIntoView` cannot be used for this: it scrolls every ancestor that can
 * scroll, up to and including the page. The popup is a Popper, and a Popper is
 * mounted at the document origin and only placed afterwards, so an entry asked
 * to be revealed in that moment drags the whole page to the top of the document
 * — and back down again once the popup has been measured.
 */
export const keepInView = (el: HTMLElement) => {
    const box = scrollableAncestor(el);
    if (!box) {
        // Nothing around the entry scrolls, so there is nothing to reveal. The
        // page is not a fallback target.
        return;
    }
    const item = el.getBoundingClientRect();
    const bounds = box.getBoundingClientRect();
    if (item.top < bounds.top) {
        box.scrollTop -= bounds.top - item.top;
    } else if (item.bottom > bounds.bottom) {
        box.scrollTop += item.bottom - bounds.bottom;
    }
};
