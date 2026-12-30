/**
 * Reads a JSON field of a stored record without letting one bad row throw.
 *
 * IndexedDB hands back whatever was written under a given name, and a row can
 * outlive the build that wrote it: a field that a newer version expects may be
 * simply absent, and one that was rewritten by hand or by an older schema may
 * not be JSON at all. Where such a field only feeds a label, throwing takes
 * the whole page down over the one thing it was going to show — so the reader
 * of a stored field answers `null` instead, and the caller decides what the
 * absence looks like.
 */
export const parseStoredJson = <T>(raw?: string | null): T | null => {
    if (!raw) {
        return null;
    }
    try {
        return JSON.parse(raw) as T;
    } catch {
        return null;
    }
};
