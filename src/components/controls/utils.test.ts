import { describe, expect, it } from 'vitest';
import { keepInView } from './utils';

// jsdom lays nothing out: every rect is zero and no element is ever scrollable.
// So the rects are handed over by hand and the box's `scrollTop` is made
// writable — the arithmetic that decides what gets scrolled is what is under
// test here.
const rect = (el: HTMLElement, top: number, bottom: number) => {
    el.getBoundingClientRect = () =>
        ({ top, bottom, height: bottom - top, width: 0, left: 0, right: 0, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    return el;
};

const scrollBox = (top: number, bottom: number, initial = 0) => {
    const el = document.createElement('div');
    el.style.overflowY = 'auto';
    let scrollTop = initial;
    Object.defineProperty(el, 'scrollTop', {
        get: () => scrollTop,
        set: (v: number) => {
            scrollTop = v;
        },
        configurable: true,
    });
    return rect(el, top, bottom);
};

const entry = (top: number, bottom: number) => rect(document.createElement('li'), top, bottom);

describe('keepInView', () => {
    it('scrolls the box down to reveal an entry below it', () => {
        const box = scrollBox(100, 400);
        const el = entry(430, 470);
        box.appendChild(el);
        keepInView(el);
        expect(box.scrollTop).toBe(70);
    });

    it('scrolls the box up to reveal an entry above it', () => {
        const box = scrollBox(100, 400, 200);
        const el = entry(40, 80);
        box.appendChild(el);
        keepInView(el);
        expect(box.scrollTop).toBe(140);
    });

    it('leaves the box alone while the entry is inside it', () => {
        const box = scrollBox(100, 400, 50);
        const el = entry(120, 160);
        box.appendChild(el);
        keepInView(el);
        expect(box.scrollTop).toBe(50);
    });

    it('stops at the nearest ancestor that scrolls', () => {
        const box = scrollBox(100, 400);
        const list = document.createElement('ul');
        box.appendChild(list);
        const el = entry(430, 470);
        list.appendChild(el);
        keepInView(el);
        expect(box.scrollTop).toBe(70);
    });

    it('never reaches for the page when nothing around the entry scrolls', () => {
        // The page is what `scrollIntoView` would have scrolled: while the
        // popup is still sitting at the document origin, that is the whole page
        // jumping to the top of the document.
        const page = document.documentElement;
        const writes: number[] = [];
        Object.defineProperty(page, 'scrollTop', {
            get: () => 0,
            set: (v: number) => {
                writes.push(v);
            },
            configurable: true,
        });
        const el = entry(5000, 5040);
        document.body.appendChild(el);
        keepInView(el);
        el.remove();
        expect(writes).toEqual([]);
    });
});
