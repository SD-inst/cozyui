// The search index of a tag — shared by the danbooru import and the user's own
// tags, so both answer to the same spellings.
//
// A tag is found by any word of its name or of any of its aliases: `_` and
// spaces separate words, so `single_static_shot` answers to `single` and to
// `shot` alike. Words are lower-cased because the completion always asks in
// lower case. An alias that keeps the danbooru habit of a leading slash
// (`/fsn`) is indexed both with the slash and without it, and the completion
// strips a leading slash from what was typed — so the shortcut works with or
// without it.
export const buildTagIndex = (name: string, alias: string[]): string[] => {
    const words = [name, ...alias].flatMap((w) => w.split(/[_\s]+/));
    const cleaned = [
        ...new Set(
            words
                .map((w) => w.toLowerCase().replace(/[^a-zA-Z0-9./+:!?-]/g, ''))
                .flatMap((w) => (w.startsWith('/') ? [w, w.slice(1)] : [w])),
        ),
    ].filter((w) => !!w);
    // A name made of nothing but punctuation cleans away entirely; keep the raw
    // words so such a tag is still reachable rather than silently unfindable.
    return cleaned.length ? cleaned : words;
};
