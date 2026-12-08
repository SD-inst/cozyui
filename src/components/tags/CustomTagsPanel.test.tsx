import 'fake-indexeddb/auto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { db } from '../history/db';
import { CustomTagsPanel } from './CustomTagsPanel';

// jsdom has no scrollIntoView, and the accordion scrolls itself into view as
// soon as it finishes expanding.
beforeAll(() => {
    Element.prototype.scrollIntoView = vi.fn();
});

/** Open the accordion, which is where its content first mounts. Named, so the
 *  toggle is picked out whatever else the section grows. */
const expand = () =>
    fireEvent.click(screen.getByRole('button', { name: /Custom tags/i }));

const fill = (label: string, value: string) => {
    const field = screen.getByLabelText(label);
    fireEvent.change(field, { target: { value } });
    return field;
};

describe('CustomTagsPanel', () => {
    beforeEach(async () => {
        await db.customTags.clear();
    });

    it('stores a tag with its aliases and the index built from both', async () => {
        render(<CustomTagsPanel />);
        expand();
        expect(await screen.findByText('No custom tags yet')).toBeInTheDocument();
        fill('Tag', 'single static shot');
        fill('Aliases', 'sss, sst');
        fireEvent.click(screen.getByRole('button', { name: 'Add' }));
        expect(
            await screen.findByText('single static shot'),
        ).toBeInTheDocument();
        const saved = await db.customTags.get('single static shot');
        expect(saved?.alias).toEqual(['sss', 'sst']);
        expect(saved?.index).toEqual(['single', 'static', 'shot', 'sss', 'sst']);
    });

    it('keeps one tag per name rather than letting a rename eat the other', async () => {
        render(<CustomTagsPanel />);
        expand();
        fill('Tag', 'blue horizon');
        fireEvent.click(screen.getByRole('button', { name: 'Add' }));
        await screen.findByText('blue horizon');
        fill('Tag', 'blue horizon');
        fireEvent.click(screen.getByRole('button', { name: 'Add' }));
        // The second one is refused: the name is what the completion inserts,
        // so two tags of one name would leave one of them unreachable.
        await waitFor(() => expect(db.customTags.count()).resolves.toBe(1));
    });

    it('moves a tag to its new name when it is renamed', async () => {
        await db.customTags.put({
            name: 'old name',
            alias: ['o'],
            index: ['old', 'name', 'o'],
            updatedAt: Date.now(),
        });
        render(<CustomTagsPanel />);
        expand();
        await screen.findByText('old name');
        fireEvent.click(screen.getByRole('button', { name: 'Edit tag' }));
        // The add row has a field of the same label; this is the row's own.
        fireEvent.change(screen.getByDisplayValue('old name'), {
            target: { value: 'new name' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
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
        expand();
        await screen.findByText('gone');
        fireEvent.click(screen.getByRole('button', { name: 'Delete tag' }));
        fireEvent.click(await screen.findByRole('button', { name: 'OK' }));
        await waitFor(() => expect(db.customTags.count()).resolves.toBe(0));
    });
});
