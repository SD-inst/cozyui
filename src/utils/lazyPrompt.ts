/**
 * A system prompt that is imported only when a generation needs it.
 *
 * Every module under `components/chat/prompts/` is a big template file, and
 * every workflow tab renders its chat whether or not the user ever opens it, so
 * a prompt that resolves on mount is a prompt the app downloads on startup —
 * which is exactly what splitting it into its own chunk was meant to avoid.
 * Resolution is therefore left to the code that is about to spend the prompt,
 * and memoized here so a second generation does not go through the loader
 * again.
 *
 * A loader must be a stable module-level constant: the memo is keyed by the
 * loader's identity, so an inline arrow re-imports on every call.
 */
export type lazyPromptType = string | (() => Promise<string>);

/**
 * Prompts already resolved, by the loader that produced them. A rejection is
 * evicted rather than kept, so one failed chunk fetch — the app offline, or a
 * stale index pointing at hashed chunks a redeploy removed — does not poison
 * the loader for the rest of the session.
 */
const resolved = new WeakMap<() => Promise<string>, Promise<string>>();

export const resolveLazyPrompt = async (
    prompt?: lazyPromptType,
): Promise<string | undefined> => {
    if (prompt === undefined) {
        return undefined;
    }
    if (typeof prompt === 'string') {
        return prompt;
    }
    let pending = resolved.get(prompt);
    if (!pending) {
        // Wrapped so a loader that throws before returning a promise still goes
        // through the eviction below instead of escaping the cache logic.
        pending = (async () => prompt())();
        resolved.set(prompt, pending);
        // `pending` stays rejected for whoever awaits it; this handler exists
        // only to keep that rejection out of the cache.
        void pending.catch(() => resolved.delete(prompt));
    }
    return pending;
};
