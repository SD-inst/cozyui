import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';

import { db } from '../components/history/db';
import {
    readChatDraft,
    readChatSection,
    saveChatDraft,
} from './useChatState';

describe('chat drafts', () => {
    beforeEach(async () => {
        await db.chatDrafts.clear();
        await db.chatSections.clear();
    });

    it('reads an empty string where nothing was typed', async () => {
        expect(await readChatDraft('SD', 'generation')).toBe('');
    });

    it('keeps the text of one section apart from the other', async () => {
        await saveChatDraft('SD', 'generation', 'write me a caption');
        await saveChatDraft('SD', 'editing', 'make it darker');

        expect(await readChatDraft('SD', 'generation')).toBe('write me a caption');
        expect(await readChatDraft('SD', 'editing')).toBe('make it darker');
    });

    it('keeps the text of one tab apart from another', async () => {
        await saveChatDraft('SD', 'generation', 'for the image tab');
        await saveChatDraft('Hunyuan T2V', 'generation', 'for the video tab');

        expect(await readChatDraft('SD', 'generation')).toBe('for the image tab');
        expect(await readChatDraft('Hunyuan T2V', 'generation')).toBe(
            'for the video tab',
        );
    });

    it('removes the row once the field is empty again', async () => {
        await saveChatDraft('SD', 'generation', 'half a question');
        await saveChatDraft('SD', 'generation', '');

        expect(await readChatDraft('SD', 'generation')).toBe('');
        // Gone, not parked: the table holds pending text, nothing else.
        expect(await db.chatDrafts.count()).toBe(0);
    });

    it('reports no section for a tab that was never used', async () => {
        expect(await readChatSection('SD')).toBeNull();

        await db.chatSections.put({ tab: 'SD', mode: 'editing' });
        expect(await readChatSection('SD')).toBe('editing');
    });
});
