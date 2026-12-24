import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { db } from '../components/history/db';
import {
    archiveSection,
    listChatHistory,
    takeChat,
    trimChatHistory,
} from './useChatHistory';
import type { OpenAIMessage } from './useOpenAIChat';

const dialog = (text: string): OpenAIMessage[] => [
    { role: 'user', content: text },
    { role: 'assistant', content: `answer to ${text}` },
];

// Filing and trimming are both about order, so the clock the rows are stamped
// with has to move on its own schedule rather than whatever millisecond the
// test machine happens to be in.
let clock = 1_700_000_000_000;

beforeEach(() => {
    vi.spyOn(Date, 'now').mockImplementation(() => ++clock);
});

afterEach(() => {
    vi.restoreAllMocks();
});

const clear = () => db.chatHistory.clear();

describe('archiveSection', () => {
    beforeEach(clear);

    it('files a dialog so it comes back listed newest first', async () => {
        await archiveSection('SD', 'generation', dialog('first'), 'first', 10);
        await archiveSection('SD', 'generation', dialog('second'), 'second', 10);

        const listed = await listChatHistory('SD', 'generation', 10);
        expect(listed.map((item) => item.preview)).toEqual([
            'second',
            'first',
        ]);
        // The menu draws a row from the preview and the timestamp alone; a
        // dialog's payload — with its base64 media — is not read to do it.
        expect(listed[0]).not.toHaveProperty('messages');
    });

    it('does not file an empty chat', async () => {
        await archiveSection('SD', 'generation', dialog('kept'), 'kept', 10);
        await archiveSection('SD', 'generation', [], '', 10);

        expect(
            (await listChatHistory('SD', 'generation', 10)).map((i) => i.preview),
        ).toEqual(['kept']);
    });

    it('keeps nothing once the limit is zero, and drops what was kept', async () => {
        await archiveSection('SD', 'generation', dialog('kept'), 'kept', 10);
        await archiveSection('SD', 'generation', dialog('new'), 'new', 0);

        expect(await listChatHistory('SD', 'generation', 10)).toEqual([]);
        expect(await db.chatHistory.count()).toBe(0);
    });

    it('drops the oldest once the list is over the limit', async () => {
        for (const text of ['one', 'two', 'three', 'four']) {
            await archiveSection(
                'SD',
                'generation',
                dialog(text),
                text,
                2,
            );
        }
        expect(
            (await listChatHistory('SD', 'generation', 10)).map((i) => i.preview),
        ).toEqual(['four', 'three']);
    });

    it('leaves the other tab and the other section of this tab alone', async () => {
        await archiveSection('SD', 'generation', dialog('sd'), 'sd', 10);
        await archiveSection('SD', 'editing', dialog('edit'), 'edit', 10);
        await archiveSection('T2V', 'generation', dialog('t2v'), 't2v', 10);

        expect(
            (await listChatHistory('SD', 'editing', 10)).map((i) => i.preview),
        ).toEqual(['edit']);
        expect(
            (await listChatHistory('T2V', 'generation', 10)).map(
                (i) => i.preview,
            ),
        ).toEqual(['t2v']);

        // Trimming one section is not a way to empty another.
        await trimChatHistory('SD', 'generation', 0);
        expect(await db.chatHistory.count()).toBe(2);
    });
});

describe('takeChat', () => {
    beforeEach(clear);

    it('hands the dialog over and takes it out of the list', async () => {
        await archiveSection('SD', 'generation', dialog('mine'), 'mine', 10);
        const [item] = await listChatHistory('SD', 'generation', 10);

        expect(await takeChat(item.id)).toEqual(dialog('mine'));
        expect(await listChatHistory('SD', 'generation', 10)).toEqual([]);
    });

    it('leaves a row it cannot read where it is', async () => {
        await db.chatHistory.add({
            tab: 'SD',
            mode: 'generation',
            preview: 'broken',
            messages: '{not json',
            timestamp: Date.now(),
        });
        const [item] = await listChatHistory('SD', 'generation', 10);

        expect(await takeChat(item.id)).toBeNull();
        expect(
            (await listChatHistory('SD', 'generation', 10)).map((i) => i.preview),
        ).toEqual(['broken']);
    });
});
