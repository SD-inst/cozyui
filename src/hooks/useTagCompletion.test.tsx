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
    return (
        <>
            <input
                ref={ref}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={tags.onKeyDown}
            />
            <span data-testid='open'>
                {String(tags.suggestion.open)}
            </span>
            <span data-testid='suggestions'>
                {tags.suggestion.tags.map((t) => t.name).join('|')}
            </span>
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
    fireEvent.change(input);
};

const press = (input: HTMLInputElement, key: string, code = key) =>
    fireEvent.keyDown(input, { key, code });

const offered = () => screen.getByTestId('suggestions').textContent;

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
        typeIn(input, 'sss');
        press(input, 's', 'KeyS');
        await waitFor(() =>
            expect(offered()).toBe('single static shot'),
        );
    });

    it('replaces the shortcut with the phrase, in a field that takes no separator', async () => {
        const commit = vi.fn();
        render(<Field separator='' commit={commit} />);
        const input = screen.getByRole('textbox') as HTMLInputElement;
        typeIn(input, 'sss');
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
        typeIn(input, 'aaa sss bbb', 7);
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
        typeIn(input, 'sm');
        press(input, 'm', 'KeyM');
        await waitFor(() => expect(offered()).toBe('slow_motion'));
        press(input, 'Enter');
        await waitFor(() => expect(commit).toHaveBeenCalledWith('slow motion'));
    });

    it('offers nothing when the field does not complete tags', async () => {
        render(<Field separator='' commit={vi.fn()} enabled={false} />);
        const input = screen.getByRole('textbox') as HTMLInputElement;
        typeIn(input, 'sss');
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
        typeIn(input, 'sss');
        press(input, 's', 'KeyS');
        await waitFor(() => expect(isOpen()).toBe(true));
        press(input, 'Escape');
        await waitFor(() => expect(isOpen()).toBe(false));
    });
});
