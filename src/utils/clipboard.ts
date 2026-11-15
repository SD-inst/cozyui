/**
 * Put text on the clipboard.
 *
 * `navigator.clipboard` exists only in a secure context, while the app is
 * normally served over plain http on a LAN address — so the legacy copy command
 * on a throwaway textarea is kept as the fallback. Resolves false when neither
 * path worked; the caller then says so and leaves the text on screen, where it
 * can still be selected by hand.
 */
export const copyText = async (text: string): Promise<boolean> => {
    const write = navigator.clipboard?.writeText?.bind(navigator.clipboard);
    if (write) {
        try {
            await write(text);
            return true;
        } catch {
            // denied permission or a lost focus: fall through to the legacy path
        }
    }
    const area = document.createElement('textarea');
    area.value = text;
    area.readOnly = true;
    // On-screen but invisible: a detached or zero-size field is not selectable,
    // so the selection the copy command reads would be empty.
    area.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(area);
    area.select();
    let copied = false;
    try {
        copied = document.execCommand('copy');
    } catch {
        copied = false;
    }
    area.remove();
    return copied;
};
