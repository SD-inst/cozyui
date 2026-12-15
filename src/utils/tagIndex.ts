// The search index of a tag — shared by the danbooru import and the user's own
// tags, so both answer to the same spellings.
//
// A tag is found by any word of its name or of any of its aliases: `_` and
// spaces separate words, so `single_static_shot` answers to `single` and to
// `shot` alike. Words are lower-cased because the completion always asks in
// lower case. A shortcut that keeps the danbooru habit of a leading slash
// (`/fsn`) is indexed without it: the completion requires the slash and drops
// it before the lookup, so `fsn` is all the index ever needs.
export const buildTagIndex = (name: string, alias: string[]): string[] => {
    const words = [name, ...alias].flatMap((w) => w.split(/[_\s]+/));
    const cleaned = [
        ...new Set(
            words
                .map((w) =>
                    w
                        .toLowerCase()
                        .replace(/[^a-zA-Z0-9./+:!?-]/g, '')
                        // The shortcut's slash is the trigger, not a letter of
                        // the word: the completion drops it before the lookup,
                        // so the index holds the bare word.
                        .replace(/^\/+/, ''),
                )
                .filter((w) => !!w),
        ),
    ];
    // A name made of nothing but punctuation cleans away entirely; keep the raw
    // words so such a tag is still reachable rather than silently unfindable.
    return cleaned.length ? cleaned : words;
};
