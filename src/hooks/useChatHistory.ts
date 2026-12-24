import Dexie from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect } from 'react';
import { db } from '../components/history/db';
import { useTabName } from '../components/contexts/TabContext';
import { settings } from './settings';
import { useNumberSetting } from './useSetting';
import type { OpenAIMessage } from './useOpenAIChat';

/**
 * The archived dialogs of one chat.
 *
 * A chat is disposable by design — CLEAR empties it, and the model has to be
 * asked again — so the one thing worth keeping is the conversation itself,
 * which would otherwise be gone. Clearing therefore files the dialog away, and
 * the same happens when a stored dialog is taken out: what was on screen goes
 * into the list in its place, so a swap never costs anything.
 *
 * Everything is scoped to a tab *and* a chat section, because those are the two
 * things that make a dialog of a different kind: the same tab's generation and
 * editing chats are separate conversations, and one tab's dialog has nothing to
 * say on another.
 */

/** How many dialogs one chat section keeps, unless the user says otherwise. */
export const DEFAULT_CHAT_HISTORY = 10;

/** What the history menu needs to know about a stored dialog. */
export type ChatHistoryItem = {
    id: number;
    preview: string;
    timestamp: number;
};

// One section's dialogs, in the order the menu lists them. The compound index
// `[tab+mode+timestamp]` is exactly this query: a cursor over one section's
// entries, no scan of anyone else's.
const ofSection = (tab: string, mode: string) =>
    db.chatHistory
        .where('[tab+mode+timestamp]')
        .between([tab, mode, Dexie.minKey], [tab, mode, Dexie.maxKey]);

/** Newest first, at most `limit` of them, and never the message bodies. */
export const listChatHistory = async (
    tab: string,
    mode: string,
    limit: number,
): Promise<ChatHistoryItem[]> => {
    if (limit <= 0) {
        return [];
    }
    const rows = await ofSection(tab, mode).reverse().limit(limit).toArray();
    return rows.map((row) => ({
        id: row.id as number,
        preview: row.preview,
        timestamp: row.timestamp,
    }));
};

/**
 * Drops everything past the limit, oldest first. A limit of 0 is history
 * switched off, and then what was kept before goes too — turning it off means
 * not keeping it, not hiding it.
 */
export const trimChatHistory = async (
    tab: string,
    mode: string,
    limit: number,
): Promise<void> => {
    const keys = await ofSection(tab, mode).reverse().primaryKeys();
    const stale = keys.slice(Math.max(limit, 0));
    if (stale.length) {
        await db.chatHistory.bulkDelete(stale);
    }
};

/**
 * Files the dialog on screen away and leaves the list at `limit`.
 *
 * Two things are deliberately not filed: a chat with nothing in it, which would
 * push a real dialog out of a list the user has kept short on purpose, and
 * anything at all once history is switched off. The trim runs either way, so
 * the moment the user turns history off is also the moment what had been kept
 * stops taking room up.
 */
export const archiveSection = async (
    tab: string,
    mode: string,
    messages: OpenAIMessage[],
    preview: string,
    limit: number,
): Promise<void> => {
    if (limit > 0 && messages.length) {
        await db.chatHistory.add({
            tab,
            mode,
            preview,
            messages: JSON.stringify(messages),
            timestamp: Date.now(),
        });
    }
    await trimChatHistory(tab, mode, limit);
};

/**
 * Reads a dialog out of the list and takes it out of it. The removal is what
 * keeps the list from growing every time a dialog goes in and out of the chat —
 * and it is safe because the caller files the dialog it is replacing first.
 *
 * A row whose payload does not parse is left where it is: there is nothing to
 * load, and a history entry the app cannot read is still the user's data.
 */
export const takeChat = async (
    id: number,
): Promise<OpenAIMessage[] | null> => {
    const row = await db.chatHistory.get(id);
    if (!row) {
        return null;
    }
    let messages: OpenAIMessage[];
    try {
        messages = JSON.parse(row.messages) as OpenAIMessage[];
    } catch {
        return null;
    }
    await db.chatHistory.delete(id);
    return messages;
};

/**
 * The archived dialogs of the current tab's chat section `mode`: the list to
 * show, and the three things one can do to it — file the dialog on screen,
 * swap it for a stored one, throw one away.
 */
export const useChatHistory = (mode: string) => {
    const tab = useTabName();
    // `undefinedAwait` is not passed, so the hook answers with the default;
    // its declared return type still says a read may be pending, and a pending
    // limit must not become "keep nothing".
    const limit =
        useNumberSetting(settings.chat_history_limit, DEFAULT_CHAT_HISTORY) ??
        DEFAULT_CHAT_HISTORY;

    const entries =
        useLiveQuery(
            () => listChatHistory(tab, mode, limit),
            [tab, mode, limit],
        ) ?? [];

    // Lowering the limit — or switching history off — reaches the stored
    // dialogs at once, rather than whenever the next one happens to be filed.
    useEffect(() => {
        void trimChatHistory(tab, mode, limit);
    }, [tab, mode, limit]);

    const archive = useCallback(
        (messages: OpenAIMessage[], preview: string) =>
            archiveSection(tab, mode, messages, preview, limit),
        [limit, mode, tab],
    );

    const remove = useCallback((id: number) => db.chatHistory.delete(id), []);

    return { entries, limit, archive, remove, take: takeChat };
};
