/**
 * Saving a generated picture as a JPEG.
 *
 * A `new Image()` owns nothing until it has loaded: while the fetch is in
 * flight its `width`/`height` are 0. Reading them next to `src = url` sizes
 * the canvas 0×0, `drawImage` paints nothing on it, and `toBlob()` answers a
 * canvas with no pixels with `null` — none of which throws, so the whole
 * failure used to surface as an alert that read like a flaky encoder. It was
 * not the encoder: whether the dimensions were already there depended on the
 * picture being in the browser's memory cache, which is why the same click
 * worked the second time. So everything below happens after `onload`.
 */

/** Quality the generated picture is re-encoded at. */
const JPEG_QUALITY = 0.92;

export type SaveJpegResult = 'ok' | 'load_failed' | 'encode_failed';

/**
 * Decodes a picture. Resolves only once its real size is known.
 *
 * The handlers go on before `src`. That is not for a race: the load event of a
 * picture found in the memory cache is delivered asynchronously too, so
 * `onload` is the one path both the cached and the uncached case arrive by.
 */
export const loadImage = (url: string): Promise<HTMLImageElement> =>
    new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error(`Could not load ${url}`));
        image.src = url;
    });

/**
 * Re-encodes a decoded picture as a JPEG.
 *
 * A JPEG has no alpha channel, and the browser flattens the one a PNG carries
 * onto black. Painting the canvas white first is what keeps a transparent
 * picture looking on disk the way it looks on the page.
 */
export const imageToJpegBlob = (
    image: HTMLImageElement,
    quality: number = JPEG_QUALITY,
): Promise<Blob | null> =>
    new Promise((resolve) => {
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx || !canvas.width || !canvas.height) {
            resolve(null);
            return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0);
        canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
    });

/**
 * The name a picture downloaded from this URL should get: the file ComfyUI
 * wrote, under a `.jpg` extension whatever the file on the server had.
 *
 * A `blob:` URL — a result saved into IndexedDB and read back — names no file,
 * so it falls to the default.
 */
export const jpegFilename = (url: string): string => {
    const name =
        new URL(url, location.href).searchParams.get('filename') || 'image.png';
    return `${name.replace(/\.[^.]*$/, '')}.jpg`;
};

/** Hands a blob to the browser as a file download. */
const downloadBlob = (blob: Blob, filename: string) => {
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    a.click();
    // Revoked on a timer, not at once: Safari and Firefox cancel a download
    // whose object URL is gone before the browser has picked it up.
    setTimeout(() => URL.revokeObjectURL(href), 1000);
};

/**
 * Converts a picture URL to a JPEG and downloads it.
 *
 * Never rejects: both ways this can fail are ordinary outcomes the caller
 * reports, and a rejected promise nobody awaited is a console error, which is
 * exactly the report this path used to leave no trace of.
 */
export const saveImageAsJpeg = async (
    url: string,
): Promise<SaveJpegResult> => {
    let image: HTMLImageElement;
    try {
        image = await loadImage(url);
    } catch {
        return 'load_failed';
    }
    const blob = await imageToJpegBlob(image);
    if (!blob) {
        return 'encode_failed';
    }
    downloadBlob(blob, jpegFilename(url));
    return 'ok';
};
