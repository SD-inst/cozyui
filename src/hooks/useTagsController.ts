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
 * The tag popup of one input field: what to offer, which of the offers is
 * highlighted, and how to move through them.
 * @param customOnly offer only the user's own tags. The chat is written in
 * ordinary sentences, where the whole danbooru list is noise; the prompt field
 * wants both.
 */
export const useTagsController = ({
    customOnly = false,
}: { customOnly?: boolean } = {}) => {
    const [open, setOpen] = useState(false);
    const [pos, setPos] = useState(0);
    const [tag, setTag] = useState<string>('');
    const [tags, setTags] = useState<Tags[]>([]);
    const tagRC = useRef<string>('');
    const tag_number = useNumberSetting(settings.tag_number, 10);
    useLiveQuery(async () => {
        // What this lookup answers to, recorded before anything is awaited: a
        // popup closed in the meantime lowers `tag` to '' and this is what makes
        // the answer of a lookup still in flight get dropped rather than
        // reopening the popup the user just dismissed.
        tagRC.current = tag;
        if (!tag) {
            return;
        }
        // An explicit slash is what asks for the menu: an ordinary word that
        // happens to be a prefix of a tag must not open a popup over it.
        if (!tag.startsWith('/')) {
            setOpen(false);
            setPos(0);
            return;
        }
        const words = wordsOf(tag);
        if (!words.length) {
            // only separators, nothing to suggest
            setOpen(false);
            setPos(0);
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
        setTags(found);
        // The popup is these results, so it is open while they have something
        // to show — not from the keystroke that asked for them. The list the
        // previous lookup left behind answers to another fragment; opening the
        // popup on the keystroke shows it for a frame, which is a flash of a
        // tag that was never typed.
        setOpen(found.length > 0);
        // The list is a different list now: what was highlighted may not be in
        // it any more.
        setPos(0);
    }, [customOnly, tag, tag_number]);
    const move = (inc: number) => {
        if (!tags.length) {
            return;
        }
        setPos((p) => (p + inc + tags.length) % tags.length);
    };
    return {
        open,
        setOpen: (o: boolean) => {
            setOpen(o);
            if (!o) {
                setPos(0);
                // The fragment goes back to nothing too, so that typing the
                // very same thing again is a new lookup: the popup opens on
                // what a lookup found, and a fragment that never changed asks
                // for no lookup at all.
                setTag('');
            }
        },
        pos,
        setPos,
        move,
        tags,
        setTag,
        currentTag: tags[pos],
    };
};
