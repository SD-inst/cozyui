import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { db } from '../components/history/db';
import { buildTagIndex } from '../utils/tagIndex';
import { useTagsController } from './useTagsController';

const tag = (name: string, alias: string[] = [], score = 0) => ({
    name,
    alias,
    color: 0,
    score,
    index: buildTagIndex(name, alias),
});

const own = (name: string, alias: string[] = []) => ({
    ...tag(name, alias),
    updatedAt: Date.now(),
});

const seed = async () => {
    await db.tags.bulkPut([
        tag('sss_fast', [], 100),
        tag('blue_eyes', ['blue_eye'], 500),
    ]);
    await db.customTags.bulkPut([
        own('single static shot', ['sss']),
        own('blue horizon', ['bh']),
    ]);
};

const suggestions = async (
    typed: string,
    options?: { customOnly?: boolean },
) => {
    const { result } = renderHook(() => useTagsController(options));
    act(() => result.current.setTag(typed));
    await waitFor(() => expect(result.current.tags.length).toBeGreaterThan(0));
    return result.current.tags.map((t) => t.name);
};

describe('useTagsController', () => {
    beforeEach(async () => {
        await db.tags.clear();
        await db.customTags.clear();
        await seed();
    });

    it('finds a custom tag by its alias', async () => {
        expect(await suggestions('/sss')).toContain('single static shot');
    });

    it('offers the custom tag before the danbooru list', async () => {
        expect((await suggestions('/sss'))[0]).toBe('single static shot');
    });

    it('asks for an explicit slash before offering anything', async () => {
        // The same letters without the slash are an ordinary word the tag
        // happens to be a prefix of, and a menu over them is noise.
        const { result } = renderHook(() => useTagsController());
        act(() => result.current.setTag('sss'));
        await act(async () => {
            await new Promise((r) => setTimeout(r, 50));
        });
        expect(result.current.open).toBe(false);
        expect(result.current.tags).toEqual([]);
    });

    it('needs every typed word to be part of the tag', async () => {
        expect(await suggestions('/blue horizon')).toEqual(['blue horizon']);
    });

    it('offers only the custom tags when asked to', async () => {
        expect(await suggestions('/sss', { customOnly: true })).toEqual([
            'single static shot',
        ]);
        const { result } = renderHook(() =>
            useTagsController({ customOnly: true }),
        );
        // Wait for a query that does answer, so the empty answer below is the
        // database having looked and found nothing — not the initial state.
        act(() => result.current.setTag('/bh'));
        await waitFor(() => expect(result.current.tags.length).toBe(1));
        // `blue_eyes` is in the danbooru list, and that list stays out here.
        act(() => result.current.setTag('/blue_eyes'));
        await waitFor(() => expect(result.current.tags).toEqual([]));
    });

    it('marks a custom tag as one, so the list shows no usage count', async () => {
        const { result } = renderHook(() =>
            useTagsController({ customOnly: true }),
        );
        act(() => result.current.setTag('/bh'));
        await waitFor(() => expect(result.current.tags.length).toBe(1));
        expect(result.current.tags[0].custom).toBe(true);
        expect(result.current.tags[0].alias).toEqual(['bh']);
    });
});
