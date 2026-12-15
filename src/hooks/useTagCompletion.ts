import { Tags } from '../components/history/db';
import { useTagsController } from './useTagsController';
import { useEventCallback } from '@mui/material';
import { useEffect } from 'react';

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
    // The fragment is taken when the text has actually changed, not when a key
    // was pressed. `input` is the browser saying so — for a keystroke, a paste,
    // an IME commit and an undo alike — and it arrives with the text as it
    // stands, whereas a key handler has to wait for the browser to apply the
    // key and can only guess when; guessing is what put the menu a keystroke
    // behind the field and made it depend on how fast the user types.
    // The listener sits on the document because the field can mount long after
    // this hook did — the chat's input is inside a collapsed accordion — and a
    // ref gives no notice when it is finally filled.
    const sync = useEventCallback(() => {
        const matches = token();
        tagsctl.rearm();
        tagsctl.setTag(matches?.[1]?.toLowerCase() ?? '');
    });
    useEffect(() => {
        if (!enabled) {
            return;
        }
        const onChange = (e: Event) => {
            if (e.target === inputRef.current) {
                sync();
            }
        };
        document.addEventListener('input', onChange, true);
        return () => document.removeEventListener('input', onChange, true);
    }, [enabled, inputRef, sync]);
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
        // The fragment the menu was offering is part of the text now.
        tagsctl.setTag('');
    };
    /**
     * The keystrokes the popup spends: moving the highlight, accepting it,
     * dismissing it. Nothing here changes the text, so the fragment the menu
     * belongs to is already the one the field holds.
     * @returns whether the keystroke was spent on the popup
     */
    const onKeyDown = (e: React.KeyboardEvent): boolean => {
        if (!enabled || !tagsctl.open) {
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
            tagsctl.close();
            return false;
        }
        const picked = tagsctl.currentTag;
        if (
            (e.key === 'Tab' || e.key === 'Enter') &&
            !e.shiftKey &&
            !e.ctrlKey &&
            picked
        ) {
            e.preventDefault();
            select(picked.name);
            return true;
        }
        return false;
    };
    return {
        onKeyDown,
        onBlur: () => tagsctl.close(),
        suggestion: {
            open: tagsctl.open,
            tags: tagsctl.tags,
            pos: tagsctl.pos,
            onClick: (t: Tags) => select(t.name),
        },
    };
};
