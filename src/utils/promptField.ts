/**
 * The text a prompt field holds.
 *
 * A prompt field is not always a string. `DoublePromptInput` keeps its text
 * next to the toggle that duplicates it, so on those tabs the field is
 * `{ text, duplicate }`. Anything that asks the form for the prompt the user
 * can see — the chat's editing section, say — has to look inside, or it reads
 * `[object Object]` where a prompt should be.
 */
export const promptTextOf = (value: unknown): string => {
    if (typeof value === 'string') {
        return value;
    }
    const text = (value as { text?: unknown } | null)?.text;
    return typeof text === 'string' ? text : '';
};
