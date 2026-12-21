import 'fake-indexeddb/auto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    act,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react';
import { db } from '../history/db';
import { CustomTagsPanel } from './CustomTagsPanel';

// jsdom has no scrollIntoView, and the accordion scrolls itself into view as
// soon as it finishes expanding.
beforeAll(() => {
    Element.prototype.scrollIntoView = vi.fn();
});

/** Open the accordion, which is where its content first mounts. Named, so the
 *  toggle is picked out whatever else the section grows. */
const expand = async () => {
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Custom tags/i }));
    });
};

const change = async (field: HTMLElement, value: string) => {
    await act(async () => {
        fireEvent.change(field, { target: { value } });
    });
};

const fill = async (label: string, value: string) => {
    const field = screen.getByLabelText(label);
    await change(field, value);
    return field;
};

const click = async (name: string) => {
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name }));
    });
    await settleTags();
};

const settleTags = async () => {
    await act(async () => {
        await db.customTags.orderBy('name').toArray();
    });
};

describe('CustomTagsPanel', () => {
    beforeEach(async () => {
        await db.customTags.clear();
    });

    it('stores a tag with its aliases and the index built from both', async () => {
        render(<CustomTagsPanel />);
        await expand();
        await settleTags();
        expect(await screen.findByText('No custom tags yet')).toBeInTheDocument();
        await fill('Tag', 'single static shot');
        await fill('Aliases', 'sss, sst');
        await click('Add');
        expect(
            await screen.findByText('single static shot'),
        ).toBeInTheDocument();
        const saved = await db.customTags.get('single static shot');
        expect(saved?.alias).toEqual(['sss', 'sst']);
        expect(saved?.index).toEqual(['single', 'static', 'shot', 'sss', 'sst']);
    });

    it('keeps one tag per name rather than letting a rename eat the other', async () => {
        render(<CustomTagsPanel />);
        await expand();
        await settleTags();
        await fill('Tag', 'blue horizon');
        await click('Add');
        await screen.findByText('blue horizon');
        await fill('Tag', 'blue horizon');
        await click('Add');
        // The second one is refused: the name is what the completion inserts,
        // so two tags of one name would leave one of them unreachable.
        await waitFor(async () =>
            expect(await db.customTags.count()).toBe(1),
        );
    });

    it('moves a tag to its new name when it is renamed', async () => {
        await db.customTags.put({
            name: 'old name',
            alias: ['o'],
            index: ['old', 'name', 'o'],
            updatedAt: Date.now(),
        });
        render(<CustomTagsPanel />);
        await expand();
        await settleTags();
        await screen.findByText('old name');
        await click('Edit tag');
        // The add row has a field of the same label; this is the row's own.
        await change(screen.getByDisplayValue('old name'), 'new name');
        await click('Save');
        await screen.findByText('new name');
        expect(await db.customTags.get('old name')).toBeUndefined();
        expect(await db.customTags.get('new name')).toMatchObject({
            alias: ['o'],
            index: ['new', 'name', 'o'],
        });
    });

    it('deletes a tag once it is confirmed', async () => {
        await db.customTags.put({
            name: 'gone',
            alias: [],
            index: ['gone'],
            updatedAt: Date.now(),
        });
        render(<CustomTagsPanel />);
        await expand();
        await settleTags();
        await screen.findByText('gone');
        await click('Delete tag');
        await click('OK');
        await waitFor(async () =>
            expect(await db.customTags.count()).toBe(0),
        );
    });
});
