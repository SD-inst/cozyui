import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef, useState } from 'react';
import { db } from '../components/history/db';
import { buildTagIndex } from '../utils/tagIndex';
import { useTagCompletion } from './useTagCompletion';

const seed = async () => {
    await db.customTags.bulkPut([
        {
            name: 'single static shot',
            alias: ['sss'],
            index: buildTagIndex('single static shot', ['sss']),
            updatedAt: Date.now(),
        },
        {
            name: 'slow_motion',
            alias: ['sm'],
            index: buildTagIndex('slow_motion', ['sm']),
            updatedAt: Date.now(),
        },
    ]);
};

// How many renders found the popup open. A render with the popup open that the
// user could have seen is a flash, and it happens between two awaits — so the
// only way to catch it is to count them rather than to look at a moment.
let popupRenders = 0;

const Field = ({
    separator,
    commit,
    enabled = true,
}: {
    separator: string;
    commit: (text: string) => void;
    enabled?: boolean;
}) => {
    const ref = useRef<HTMLInputElement>(null);
    const [value, setValue] = useState('');
    const tags = useTagCompletion({
        inputRef: ref,
        commit: (text) => {
            commit(text);
            setValue(text);
        },
        customOnly: true,
        enabled,
        separator,
    });
    if (tags.suggestion.open) {
        popupRenders++;
    }
    return (
        <>
            <input
                ref={ref}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={tags.onKeyDown}
                onBlur={tags.onBlur}
            />
            <span data-testid='open'>
                {String(tags.suggestion.open)}
            </span>
            {/* What the popup actually shows: `TagSuggestion` renders nothing
                at all while the popup is closed, stale list or not. */}
            {tags.suggestion.open && (
                <span data-testid='suggestions'>
                    {tags.suggestion.tags.map((t) => t.name).join('|')}
                </span>
            )}
        </>
    );
};

/**
 * Put `text` in the field the way typing does: through the prototype setter, so
 * React's value tracker sees the change, with the caret behind it.
 */
const typeIn = (input: HTMLInputElement, text: string, caret = text.length) => {
    const write = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
    )?.set as (this: HTMLInputElement, value: string) => void;
    input.focus();
    write.call(input, text);
    input.setSelectionRange(caret, caret);
    // A browser fires `input` first and the completion reads the text from it;
    // `change` is what React's own onChange is driven by.
    fireEvent.input(input);
    fireEvent.change(input);
};

const press = (input: HTMLInputElement, key: string, code = key) =>
    fireEvent.keyDown(input, { key, code });

const offered = () =>
    screen.queryByTestId('suggestions')?.textContent ?? '';

const isOpen = () => screen.getByTestId('open').textContent === 'true';

describe('useTagCompletion', () => {
    beforeEach(async () => {
        await db.customTags.clear();
        await db.tags.clear();
        await seed();
    });

    it('offers the tag behind the shortcut being typed', async () => {
        render(<Field separator='' commit={vi.fn()} />);
        const input = screen.getByRole('textbox') as HTMLInputElement;
        typeIn(input, '/sss');
        press(input, 's', 'KeyS');
        await waitFor(() =>
            expect(offered()).toBe('single static shot'),
        );
    });

    it('does not show the previous list while a new letter is looked up', async () => {
        render(<Field separator='' commit={vi.fn()} />);
        const input = screen.getByRole('textbox') as HTMLInputElement;
        typeIn(input, '/sss');
        press(input, 's', 'KeyS');
        await waitFor(() => expect(offered()).toBe('single static shot'));
        popupRenders = 0;

        // Delete the shortcut, then type a letter nothing answers to. The list
        // of the previous lookup is still held by the controller; opening the
        // popup on the keystroke shows it for a frame — a tag that was never
        // typed, there and gone.
        typeIn(input, '');
        press(input, 'Backspace');
        await waitFor(() => expect(isOpen()).toBe(false));
        popupRenders = 0;
        // A letter with no slash in front of it: the fragment no longer asks
        // for the menu, and the list of the previous lookup stays hidden.
        typeIn(input, 'a');
        press(input, 'a', 'KeyA');
        await act(async () => {
            await new Promise((r) => setTimeout(r, 50));
        });
        expect(popupRenders).toBe(0);
        expect(offered()).toBe('');
        expect(isOpen()).toBe(false);
    });

    it('offers the tag again once the same fragment is typed again', async () => {
        render(<Field separator='' commit={vi.fn()} />);
        const input = screen.getByRole('textbox') as HTMLInputElement;
        typeIn(input, '/sss');
        press(input, 's', 'KeyS');
        await waitFor(() => expect(offered()).toBe('single static shot'));

        // Erase it and type the same thing back. The popup opens on what a
        // lookup found, so a fragment that never changed would ask for no
        // lookup at all and the popup would stay hidden.
        typeIn(input, '');
        press(input, 'Backspace');
        await waitFor(() => expect(isOpen()).toBe(false));
        typeIn(input, '/sss');
        press(input, 's', 'KeyS');
        await waitFor(() => expect(offered()).toBe('single static shot'));

        // Same after dismissing the popup with Escape rather than erasing.
        press(input, 'Escape');
        await waitFor(() => expect(isOpen()).toBe(false));
        typeIn(input, '/sss');
        press(input, 's', 'KeyS');
        await waitFor(() => expect(offered()).toBe('single static shot'));
    });

    it('offers the shortcut again after the whole fragment is erased', async () => {
        render(<Field separator='' commit={vi.fn()} />);
        const input = screen.getByRole('textbox') as HTMLInputElement;
        typeIn(input, '/s');
        press(input, 's', 'KeyS');
        await waitFor(() => expect(isOpen()).toBe(true));

        // Backspace over the whole fragment, one character at a time, then
        // type it back.
        typeIn(input, '/');
        press(input, 'Backspace');
        await waitFor(() => expect(isOpen()).toBe(false));
        typeIn(input, '');
        press(input, 'Backspace');
        typeIn(input, '/');
        press(input, '/');
        typeIn(input, '/s');
        press(input, 's', 'KeyS');
        // `/s` is a prefix of both aliases, so both tags are offered.
        await waitFor(() =>
            expect(offered()).toBe('single static shot|slow_motion'),
        );
    });

    it('offers the shortcut when the erase is faster than the lookups', async () => {
        render(<Field separator='' commit={vi.fn()} />);
        const input = screen.getByRole('textbox') as HTMLInputElement;
        typeIn(input, '/s');
        press(input, 's', 'KeyS');
        await waitFor(() => expect(isOpen()).toBe(true));

        // Two keystrokes land before the first deferred lookup has run, so
        // every one of them reads the field as it is at the end of the erase.
        typeIn(input, '');
        press(input, 'Backspace');
        press(input, 'Backspace');
        await act(async () => {
            await new Promise((r) => setTimeout(r, 50));
        });
        typeIn(input, '/s');
        press(input, 's', 'KeyS');
        await waitFor(() =>
            expect(offered()).toBe('single static shot|slow_motion'),
        );
    });

    it('offers the shortcut again after the field was left and typed in', async () => {
        render(<Field separator='' commit={vi.fn()} />);
        const input = screen.getByRole('textbox') as HTMLInputElement;
        typeIn(input, '/s');
        press(input, 's', 'KeyS');
        await waitFor(() => expect(isOpen()).toBe(true));

        // The user clicks away: the menu closes, the fragment stays in the
        // field. Coming back and typing the shortcut again must offer it —
        // the field never changed, so nothing may depend on a change.
        fireEvent.blur(input);
        await waitFor(() => expect(isOpen()).toBe(false));
        typeIn(input, '/');
        press(input, 'Backspace');
        typeIn(input, '/s');
        press(input, 's', 'KeyS');
        await waitFor(() =>
            expect(offered()).toBe('single static shot|slow_motion'),
        );
    });

    it('offers the tag for a shortcut that arrives without a keystroke', async () => {
        render(<Field separator='' commit={vi.fn()} />);
        const input = screen.getByRole('textbox') as HTMLInputElement;
        // A paste, an IME commit or an undo change the text without the keys the
        // completion used to wait for — the field says what it holds now, and
        // that is enough to ask for the menu.
        typeIn(input, '/sss');
        await waitFor(() => expect(offered()).toBe('single static shot'));
    });

    it('opens nothing for an ordinary word', async () => {
        render(<Field separator='' commit={vi.fn()} />);
        const input = screen.getByRole('textbox') as HTMLInputElement;
        // Words of the tag's own name, and its alias, typed as plain words:
        // the menu is a shortcut menu, and only a slash opens it.
        for (const word of ['single', 'shot', 'sss', 'sm']) {
            const key = word[word.length - 1];
            typeIn(input, word);
            press(input, key, 'Key' + key.toUpperCase());
            await act(async () => {
                await new Promise((r) => setTimeout(r, 50));
            });
            expect(isOpen()).toBe(false);
            expect(offered()).toBe('');
        }
    });

    it('replaces the shortcut with the phrase, in a field that takes no separator', async () => {
        const commit = vi.fn();
        render(<Field separator='' commit={commit} />);
        const input = screen.getByRole('textbox') as HTMLInputElement;
        typeIn(input, '/sss');
        press(input, 's', 'KeyS');
        await waitFor(() => expect(offered()).toBe('single static shot'));
        press(input, 'Enter');
        await waitFor(() =>
            expect(commit).toHaveBeenCalledWith('single static shot'),
        );
    });

    it('keeps the text around the shortcut, and separates the tag in a prompt field', async () => {
        const commit = vi.fn();
        render(<Field separator=', ' commit={commit} />);
        const input = screen.getByRole('textbox') as HTMLInputElement;
        typeIn(input, 'aaa /sss bbb', 8);
        press(input, 's', 'KeyS');
        await waitFor(() => expect(offered()).toBe('single static shot'));
        press(input, 'Enter');
        await waitFor(() =>
            expect(commit).toHaveBeenCalledWith('aaa single static shot, bbb'),
        );
    });

    it('writes an underscored tag out as words', async () => {
        const commit = vi.fn();
        render(<Field separator='' commit={commit} />);
        const input = screen.getByRole('textbox') as HTMLInputElement;
        typeIn(input, '/sm');
        press(input, 'm', 'KeyM');
        await waitFor(() => expect(offered()).toBe('slow_motion'));
        press(input, 'Enter');
        await waitFor(() => expect(commit).toHaveBeenCalledWith('slow motion'));
    });

    it('offers nothing when the field does not complete tags', async () => {
        render(<Field separator='' commit={vi.fn()} enabled={false} />);
        const input = screen.getByRole('textbox') as HTMLInputElement;
        typeIn(input, '/sss');
        press(input, 's', 'KeyS');
        // The lookup is deferred by a timeout; past it the field is still
        // plain. `act` because a deferred keystroke lands outside the event.
        await act(async () => {
            await new Promise((r) => setTimeout(r, 50));
        });
        expect(isOpen()).toBe(false);
        expect(offered()).toBe('');
    });

    it('closes the popup on Escape', async () => {
        render(<Field separator='' commit={vi.fn()} />);
        const input = screen.getByRole('textbox') as HTMLInputElement;
        typeIn(input, '/sss');
        press(input, 's', 'KeyS');
        await waitFor(() => expect(isOpen()).toBe(true));
        press(input, 'Escape');
        await waitFor(() => expect(isOpen()).toBe(false));
    });
});
