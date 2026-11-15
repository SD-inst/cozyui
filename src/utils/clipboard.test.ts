import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyText } from './clipboard';

// The app is served over plain http on a LAN address most of the time, which is
// exactly where `navigator.clipboard` is missing, so both paths are pinned: the
// modern API when the page has one, the legacy command when it does not, and an
// honest false when neither works.
describe('copyText', () => {
    const storedClipboard = navigator.clipboard;
    const storedExec = document.execCommand;

    afterEach(() => {
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: storedClipboard,
        });
        document.execCommand = storedExec;
    });

    const setClipboard = (value: unknown) =>
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value,
        });

    it('writes through the clipboard API when the page has one', async () => {
        const write = vi.fn().mockResolvedValue(undefined);
        setClipboard({ writeText: write });
        await expect(copyText('hello')).resolves.toBe(true);
        expect(write).toHaveBeenCalledWith('hello');
    });

    it('falls back to the legacy copy command without the clipboard API', async () => {
        setClipboard(undefined);
        const exec = vi.fn().mockReturnValue(true);
        document.execCommand = exec;
        await expect(copyText('hello')).resolves.toBe(true);
        expect(exec).toHaveBeenCalledWith('copy');
    });

    it('reports failure instead of throwing when no path can copy', async () => {
        setClipboard({
            writeText: vi.fn().mockRejectedValue(new Error('denied')),
        });
        document.execCommand = vi.fn(() => {
            throw new Error('no command');
        });
        await expect(copyText('hello')).resolves.toBe(false);
    });
});
