import { Tags } from '../components/history/db';
import { useTagsController } from './useTagsController';

// Keys that move the popup around instead of typing into the field, so they are
// answered against the value as it stands — for every other key the popup has
// to wait for the browser to apply the keystroke first.
const CONTROL_KEYS = [
    'ArrowUp',
    'ArrowDown',
    'PageUp',
    'PageDown',
    'Enter',
    'Tab',
];

const PAGE_SIZE = 10;

// The fragment being typed: the text up to the caret, cut at the last word
// separator. A newline separates too — both the prompt field and the chat are
// multiline, and a tag after one used to be looked up with the newline still
// glued to it.
const currentToken = (text: string) => /(?:[,. ]|\n|^)([^,. \n]*)$/.exec(text);

/** The part of an input field the completion reads and writes. */
export type tokenTargetType = {
    value: string;
    selectionStart: number | null;
    setSelectionRange: (start: number, end: number) => void;
};

/**
 * Tag completion for one text field: the keystrokes that drive the popup, and
 * the popup's content. The prompt field and the chat differ only in which tags
 * they offer and in what separates the inserted tag from what follows.
 */
export const useTagCompletion = <T extends tokenTargetType>({
    inputRef,
    commit,
    enabled = true,
    customOnly = false,
    separator = ', ',
}: {
    inputRef: { readonly current: T | null | undefined };
    /** Write the whole new value of the field. */
    commit: (text: string) => void;
    /** Whether this field completes tags at all. */
    enabled?: boolean;
    /** Offer only the user's own tags — see `useTagsController`. */
    customOnly?: boolean;
    /** What to put between the inserted tag and the text that follows. */
    separator?: string;
}) => {
    const tagsctl = useTagsController({ customOnly });
    const token = () => {
        const el = inputRef.current;
        if (!el) {
            return null;
        }
        const pos = el.selectionStart;
        if (pos === null) {
            return null;
        }
        return currentToken(el.value.slice(0, pos));
    };
    const select = (name: string) => {
        const el = inputRef.current;
        if (!el || !el.selectionStart) {
            return;
        }
        const matches = token();
        if (!matches || matches.length < 2 || !matches[1]) {
            return;
        }
        // The token starts after the separator the regex matched; `^` matches
        // at 0 and has no character of its own to step over.
        const start = matches.index ? matches.index + 1 : 0;
        const text = name.replace(/_/g, ' ');
        const rest = el.value.slice(el.selectionStart);
        // A space the field already holds is the separator, not a second one.
        const consumed = separator && rest.startsWith(' ') ? 1 : 0;
        commit(el.value.slice(0, start) + text + separator + rest.slice(consumed));
        const caret = start + text.length + separator.length;
        // Only after the field has taken the new value.
        setTimeout(() => el.setSelectionRange(caret, caret));
        tagsctl.setOpen(false);
    };
    /** @returns whether the keystroke was spent on the popup */
    const handle = (e: React.KeyboardEvent): boolean => {
        const matches = token();
        if (!matches || matches.length < 2 || !matches[1]) {
            tagsctl.setOpen(false);
            return false;
        }
        tagsctl.setTag(matches[1].toLowerCase());
        if (
            (e.code >= 'KeyA' && e.code <= 'KeyZ') ||
            e.code.startsWith('Digit') ||
            e.code === 'Slash' ||
            e.code === 'Minus' ||
            !e.code
        ) {
            tagsctl.setOpen(true);
        }
        if (!tagsctl.open) {
            return false;
        }
        let inc = undefined;
        if (e.key === 'ArrowUp') {
            inc = -1;
        }
        if (e.key === 'ArrowDown') {
            inc = 1;
        }
        if (e.key === 'PageUp') {
            inc = tagsctl.pos >= PAGE_SIZE ? -PAGE_SIZE : -tagsctl.pos;
        }
        if (e.key === 'PageDown') {
            inc =
                tagsctl.tags.length - tagsctl.pos > PAGE_SIZE
                    ? PAGE_SIZE
                    : tagsctl.tags.length - tagsctl.pos - 1;
        }
        if (inc !== undefined) {
            e.preventDefault();
            tagsctl.move(inc);
            return true;
        }
        if (e.key === 'Escape') {
            tagsctl.setOpen(false);
            return false;
        }
        const picked = tagsctl.currentTag;
        if (
            (e.key === 'Tab' || e.key === 'Enter') &&
            !e.shiftKey &&
            !e.ctrlKey &&
            picked
        ) {
            setTimeout(() => select(picked.name));
            e.preventDefault();
            return true;
        }
        return false;
    };
    /** @returns whether the keystroke was spent on the popup */
    const onKeyDown = (e: React.KeyboardEvent): boolean => {
        if (!enabled) {
            return false;
        }
        if (CONTROL_KEYS.includes(e.key)) {
            return handle(e);
        }
        // to use updated input field value
        setTimeout(() => handle(e));
        return false;
    };
    return {
        onKeyDown,
        onBlur: () => tagsctl.setOpen(false),
        suggestion: {
            open: tagsctl.open,
            tags: tagsctl.tags,
            pos: tagsctl.pos,
            onClick: (t: Tags) => select(t.name),
        },
    };
};
