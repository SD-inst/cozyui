import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jpegFilename, saveImageAsJpeg } from './saveAsJpeg';

/**
 * jsdom has no image decoder and no canvas backing store: `getContext()`
 * answers `null` and `toBlob()` never calls back. Both halves are replaced
 * below, which is also what makes the race this file guards observable — the
 * fake picture reports its size only when the test says it has finished
 * loading, so a canvas sized off `naturalWidth` beforehand comes out 0×0 and
 * the assertions on the painted size say so.
 */
class FakeImage {
    static all: FakeImage[] = [];
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    naturalWidth = 0;
    naturalHeight = 0;
    src = '';

    constructor() {
        FakeImage.all.push(this);
    }

    /** The picture arrived: it only now has a size. */
    finish(width: number, height: number) {
        this.naturalWidth = width;
        this.naturalHeight = height;
        this.onload?.();
    }

    fail() {
        this.onerror?.();
    }
}

const JPEG = new Blob(['jpeg-bytes'], { type: 'image/jpeg' });

/** Stubs the canvas and the download, recording what happened in what order. */
const harness = (encoded: Blob | null = JPEG) => {
    const order: string[] = [];
    const painted: Array<[number, number]> = [];
    const fills: string[] = [];
    const downloaded: string[] = [];

    // The canvas the util builds, caught where it is built: the size that
    // matters is the one it has at the moment it is painted, not the one it
    // was declared with.
    const created: HTMLCanvasElement[] = [];
    const createElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(
        ((tag: string, options?: ElementCreationOptions) => {
            const el = createElement(tag, options);
            if (tag === 'canvas') {
                created.push(el as HTMLCanvasElement);
            }
            return el;
        }) as typeof document.createElement,
    );

    const ctx = {
        fillStyle: '',
        fillRect: () => {
            fills.push(ctx.fillStyle);
            order.push('fillRect');
        },
        drawImage: () => {
            const canvas = created[created.length - 1];
            painted.push([canvas?.width ?? -1, canvas?.height ?? -1]);
            order.push('drawImage');
        },
    };

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
        () => {
            order.push('getContext');
            return ctx as unknown as CanvasRenderingContext2D;
        },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
        (callback: BlobCallback) => {
            order.push('toBlob');
            callback(encoded);
        },
    );
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(
        function (this: HTMLAnchorElement) {
            downloaded.push(this.download);
            order.push('click');
        },
    );
    URL.createObjectURL = vi.fn(() => 'blob:generated') as never;
    URL.revokeObjectURL = vi.fn() as never;

    return { order, painted, fills, downloaded };
};

const VIEW = '/view?filename=out-00013.png&subfolder=&type=original';

beforeEach(() => {
    FakeImage.all = [];
    vi.stubGlobal('Image', FakeImage);
    // The object URL is revoked on a second timer; fake timers keep it inside
    // the test that cares instead of letting it fire after the stubs are gone.
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('saveImageAsJpeg', () => {
    it('draws the picture once it has loaded, at its real size', async () => {
        const { order, painted } = harness();

        const saved = saveImageAsJpeg(VIEW);
        const image = FakeImage.all[0];
        order.push('load');
        image.finish(1024, 768);

        await expect(saved).resolves.toBe('ok');
        // A canvas created and sized before the load would be 0×0 here, and
        // `toBlob()` of a 0×0 canvas is the null that used to read as "failed
        // to convert PNG to JPG".
        expect(painted).toEqual([[1024, 768]]);
        expect(order).toEqual([
            'load',
            'getContext',
            'fillRect',
            'drawImage',
            'toBlob',
            'click',
        ]);
    });

    it('flattens the picture onto white before drawing it', async () => {
        // A JPEG has no alpha; without this the transparency of a PNG comes
        // out black.
        const { fills } = harness();

        const saved = saveImageAsJpeg(VIEW);
        FakeImage.all[0].finish(64, 64);
        await saved;

        expect(fills).toEqual(['#ffffff']);
    });

    it('reports a picture it could not read, and touches no canvas', async () => {
        const { order } = harness();

        const saved = saveImageAsJpeg(VIEW);
        FakeImage.all[0].fail();

        await expect(saved).resolves.toBe('load_failed');
        expect(order).toEqual([]);
    });

    it('reports a canvas that refused to encode, and downloads nothing', async () => {
        const { downloaded } = harness(null);

        const saved = saveImageAsJpeg(VIEW);
        FakeImage.all[0].finish(64, 64);

        await expect(saved).resolves.toBe('encode_failed');
        expect(downloaded).toEqual([]);
    });

    it('hands the browser the file under a .jpg name', async () => {
        const { downloaded } = harness();

        const saved = saveImageAsJpeg(VIEW);
        FakeImage.all[0].finish(64, 64);
        await saved;

        expect(downloaded).toEqual(['out-00013.jpg']);
        // The URL outlives the click by a second: Safari and Firefox cancel a
        // download whose object URL is already gone.
        expect(URL.revokeObjectURL).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1000);
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:generated');
    });
});

describe('jpegFilename', () => {
    it('takes the name ComfyUI wrote the file under', () => {
        expect(jpegFilename(VIEW)).toBe('out-00013.jpg');
    });

    it('changes whatever extension the stored file had, not only .png', () => {
        expect(jpegFilename('/view?filename=out.webp')).toBe('out.jpg');
        expect(jpegFilename('/view?filename=a.b.png')).toBe('a.b.jpg');
    });

    it('falls back to a name of its own for a saved result read back', () => {
        // A `blob:` URL of a file kept in IndexedDB names no file.
        expect(jpegFilename('blob:http://localhost/2f8a')).toBe('image.jpg');
    });
});
