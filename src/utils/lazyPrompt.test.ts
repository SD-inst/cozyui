import { describe, expect, it, vi } from 'vitest';
import { resolveLazyPrompt } from './lazyPrompt';

describe('resolveLazyPrompt', () => {
    it('passes a plain prompt through and resolves a missing one to nothing', async () => {
        await expect(resolveLazyPrompt('You are helpful.')).resolves.toBe(
            'You are helpful.',
        );
        await expect(resolveLazyPrompt()).resolves.toBeUndefined();
    });

    it('imports a loader once and memoizes the text it produced', async () => {
        const load = vi.fn(() => Promise.resolve('a prompt'));

        await expect(resolveLazyPrompt(load)).resolves.toBe('a prompt');
        await expect(resolveLazyPrompt(load)).resolves.toBe('a prompt');

        expect(load).toHaveBeenCalledTimes(1);
    });

    it('shares one import between callers that ask at the same time', async () => {
        const load = vi.fn(() => Promise.resolve('a prompt'));

        await expect(
            Promise.all([resolveLazyPrompt(load), resolveLazyPrompt(load)]),
        ).resolves.toEqual(['a prompt', 'a prompt']);

        expect(load).toHaveBeenCalledTimes(1);
    });

    it('keys the memo by the loader, so two prompts stay apart', async () => {
        const one = () => Promise.resolve('first');
        const two = () => Promise.resolve('second');

        await expect(resolveLazyPrompt(one)).resolves.toBe('first');
        await expect(resolveLazyPrompt(two)).resolves.toBe('second');
    });

    it('does not cache a failure, so the next generation can import again', async () => {
        let offline = true;
        const load = vi.fn(() =>
            offline
                ? Promise.reject(new Error('404'))
                : Promise.resolve('a prompt'),
        );

        await expect(resolveLazyPrompt(load)).rejects.toThrow('404');
        offline = false;
        await expect(resolveLazyPrompt(load)).resolves.toBe('a prompt');
        expect(load).toHaveBeenCalledTimes(2);
    });

    it('treats a loader that throws outright as a failed import', async () => {
        // A rejection has to come out of the call even though nothing was
        // awaited before the throw, and it must not be remembered either.
        const load = vi.fn((): Promise<string> => {
            throw new Error('bad loader');
        });

        await expect(resolveLazyPrompt(load)).rejects.toThrow('bad loader');
        expect(load).toHaveBeenCalledTimes(1);
    });
});
