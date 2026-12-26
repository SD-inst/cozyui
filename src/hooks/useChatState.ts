import { useCallback, useEffect, useRef, useState } from 'react';
import { db } from '../components/history/db';

/**
 * The parts of a chat that are not the conversation, and that the conversation
 * outlives: the question typed but not sent, and which of the two dialogs of a
 * tab the user was in.
 *
 * Both live in a component that is torn down more often than one would think.
 * The controls column of a tab is not rendered while another tab is selected
 * (`GridLeft` returns null), so switching away to look something up unmounts
 * the chat entirely; picking the other chat section unmounts this one too. The
 * dialog itself is stored by `useOpenAIChat`, so it comes back — these two did
 * not, which makes a switch away cost a long half-written question.
 */

/** The question typed into a chat section but not sent yet. */
export const readChatDraft = async (
    tab: string,
    mode: string,
): Promise<string> =>
    (await db.chatDrafts.where({ tab, id: mode }).first())?.text ?? '';

/** An empty draft is not stored, it is removed: the table holds pending text. */
export const saveChatDraft = (
    tab: string,
    mode: string,
    text: string,
): Promise<unknown> =>
    text === ''
        ? db.chatDrafts.where({ tab, id: mode }).delete()
        : db.chatDrafts.put({ tab, id: mode, text });

/** Which chat section a tab was last left in. */
export const readChatSection = async (tab: string): Promise<string | null> =>
    (await db.chatSections.get(tab))?.mode ?? null;

/**
 * Keeps the draft of one chat section across the unmounts the chat is subject
 * to, and hands it back when the section mounts again.
 *
 * `text` is whatever the field holds now, `restore` puts stored text back into
 * it. The order matters twice over: nothing may be written until the stored
 * draft has come back — an empty field before that means "not typed yet", not
 * "the user deleted it" — and whatever is pending has to be written on the way
 * out, since switching away is exactly the moment the component dies.
 */
export const useChatDraft = ({
    tab,
    mode,
    text,
    restore,
}: {
    tab: string;
    mode: string;
    text: string;
    restore: (text: string) => void;
}) => {
    const latest = useRef(text);
    latest.current = text;
    const restoreRef = useRef(restore);
    restoreRef.current = restore;
    const readDone = useRef(false);

    useEffect(() => {
        let gone = false;
        readDone.current = false;
        void readChatDraft(tab, mode).then((stored) => {
            if (gone) {
                return;
            }
            readDone.current = true;
            // Only if the user has not started typing in the meantime; the
            // read is a tick after the field is already on screen.
            if (stored && !latest.current) {
                restoreRef.current(stored);
            }
        });
        return () => {
            gone = true;
        };
    }, [tab, mode]);

    const save = useCallback(() => {
        if (!readDone.current && !latest.current) {
            return;
        }
        void saveChatDraft(tab, mode, latest.current);
    }, [tab, mode]);

    // Typing stores once the field settles rather than per keystroke...
    useEffect(() => {
        const timer = setTimeout(save, 300);
        return () => clearTimeout(timer);
    }, [text, save]);

    // ...and the last of it goes out when the section unmounts.
    useEffect(() => save, [save]);
};

/**
 * The chat section a tab was left in, remembered for the same reason the draft
 * is: without it the user is back in the generation dialog after a look
 * elsewhere, looking at the draft of the other one.
 */
export const useChatSection = <T extends string>(
    tab: string,
    fallback: T,
): [T, (mode: T) => void] => {
    const [mode, setMode] = useState<T>(fallback);
    const chosen = useRef(false);

    useEffect(() => {
        let gone = false;
        void readChatSection(tab).then((stored) => {
            // A choice the user made while this was in flight wins.
            if (!gone && stored && !chosen.current) {
                setMode(stored as T);
            }
        });
        return () => {
            gone = true;
        };
    }, [tab]);

    const choose = useCallback(
        (next: T) => {
            chosen.current = true;
            setMode(next);
            void db.chatSections.put({ tab, mode: next });
        },
        [tab],
    );

    return [mode, choose];
};
