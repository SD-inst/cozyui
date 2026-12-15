import { Table } from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState } from 'react';
import { CustomTag, Tags, db } from '../components/history/db';
import { settings } from './settings';
import { useNumberSetting } from './useSetting';

// What was typed is taken word by word: every word must be the prefix of some
// word of the tag, which is what makes `blue eyes` find `blue_eyes` and
// `single` find the tag `single static shot`. The slash that opens a shortcut
// (`/sss`) is the trigger and not part of its spelling, so it is dropped here
// before the lookup.
const wordsOf = (tag: string) =>
    tag
        .replace(/^\/+/, '')
        .split(/[_\s]+/)
        .filter((w) => !!w);

const searchTags = async <T extends { name: string }>(
    table: Table<T, string>,
    words: string[],
): Promise<T[]> => {
    const perWord = await Promise.all(
        words.map((w) =>
            table.where('index').startsWith(w).distinct().toArray(),
        ),
    );
    if (words.length === 1) {
        // one word fast path
        return perWord[0];
    }
    const names = perWord
        .map((rows) => rows.map((r) => r.name))
        // The first word's matches are the accumulator. Seeding the
        // intersection with an empty list — as this used to — makes every
        // multi-word lookup come back empty, which is why typing the second
        // word of `blue_eyes` used to lose the suggestions entirely.
        .reduce((a, b) => {
            const set = new Set(b);
            return a.filter((t) => set.has(t));
        });
    if (!names.length) {
        return [];
    }
    return table.where('name').anyOf(names).toArray();
};

const byName = (a: Tags, b: Tags) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

const asSuggestion = (tag: CustomTag): Tags => ({
    ...tag,
    // No danbooru category and no usage count to show for a tag of one's own.
    color: -1,
    score: 0,
    custom: true,
});

/**
 * The tag menu of one input field: what to offer, which of the offers is
 * highlighted, and how to move through them.
 * @param customOnly offer only the user's own tags. The chat is written in
 * ordinary sentences, where the whole danbooru list is noise; the prompt field
 * wants both.
 */
export const useTagsController = ({
    customOnly = false,
}: { customOnly?: boolean } = {}) => {
    // The fragment being completed, the answer that belongs to it, and the
    // fragment the user dismissed the menu on. Whether the menu is open is
    // derived from these three rather than kept as a fourth thing that can fall
    // out of step with them: a keystroke that leaves the fragment as it was
    // cannot be asked to open anything, and that is how a menu closed once
    // stays closed over a fragment typed again.
    const [tag, setTagState] = useState('');
    const [answer, setAnswer] = useState<{
        fragment: string;
        tags: Tags[];
    }>({ fragment: '', tags: [] });
    const [dismissed, setDismissed] = useState('');
    const [pos, setPos] = useState(0);
    const tagRC = useRef<string>('');
    const tag_number = useNumberSetting(settings.tag_number, 10);
    useLiveQuery(async () => {
        // What this lookup answers to, recorded before anything is awaited: the
        // answer of a lookup still in flight is dropped once a newer fragment
        // has taken the menu over.
        tagRC.current = tag;
        const words = wordsOf(tag);
        // An explicit slash is what asks for the menu: an ordinary word that
        // happens to be a prefix of a tag must not open a menu over it.
        if (!tag.startsWith('/') || !words.length) {
            // Nothing to offer — and the answer now names this fragment, so a
            // list left over from another one cannot be shown in its place.
            setAnswer({ fragment: tag, tags: [] });
            return;
        }
        const own = (await searchTags(db.customTags, words))
            .map(asSuggestion)
            .sort(byName);
        const booru = customOnly
            ? []
            : (await searchTags(db.tags, words)).sort((a, b) => a.score - b.score);
        if (tagRC.current !== tag) {
            // discard everything, tag has changed
            return;
        }
        // The user's own tags come first; the danbooru list follows, most
        // used first.
        const found = [...own, ...booru.reverse()].slice(0, tag_number);
        setAnswer({ fragment: tag, tags: found });
        // The list is a different list now: what was highlighted may not be in
        // it any more.
        setPos(0);
    }, [customOnly, tag, tag_number]);
    // A list belongs only to the fragment it was looked up for.
    const tags = answer.fragment === tag ? answer.tags : [];
    const open = tag.startsWith('/') && !!tags.length && dismissed !== tag;
    const move = (inc: number) => {
        if (!tags.length) {
            return;
        }
        setPos((p) => (p + inc + tags.length) % tags.length);
    };
    return {
        open,
        /** What is being completed right now. */
        setTag: (fragment: string) => setTagState(fragment),
        /** Hide the menu over this fragment; editing the text brings it back. */
        close: () => setDismissed(tag),
        /** The text changed — a menu dismissed over the previous one is over. */
        rearm: () => setDismissed(''),
        pos,
        move,
        tags,
        currentTag: tags[pos],
    };
};
