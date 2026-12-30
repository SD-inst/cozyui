import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import toast from 'react-hot-toast';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { polyglot } from '../../testUtils';
import { DownloadImageButton } from './DownloadImageButton';

/**
 * The button is thin, but it is where a failed save becomes something the user
 * can read, so that is what is checked here: which failure says what, and that
 * a successful one says nothing.
 *
 * `toast.error` is watched rather than the toast rendered — the notice is
 * react-hot-toast's job, its animation is not this component's, and a mounted
 * toaster outlives the test that mounted it.
 *
 * The picture and the canvas are stubbed the way `saveAsJpeg.test.ts` stubs
 * them: jsdom decodes nothing and paints nothing.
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

    finish(width: number, height: number) {
        this.naturalWidth = width;
        this.naturalHeight = height;
        this.onload?.();
    }

    fail() {
        this.onerror?.();
    }
}

/** A canvas that paints and encodes. `null` stands for one that cannot. */
const paintStub = (encoded: Blob | null = new Blob(['jpeg'])) => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
        () =>
            encoded
                ? ({
                      fillStyle: '',
                      fillRect: () => undefined,
                      drawImage: () => undefined,
                  } as unknown as CanvasRenderingContext2D)
                : null,
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
        (callback: BlobCallback) => void callback(encoded),
    );
};

const VIEW = '/view?filename=out-00013.png&type=original';

let toastError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
    FakeImage.all = [];
    vi.stubGlobal('Image', FakeImage);
    toastError = vi.spyOn(toast, 'error').mockImplementation(() => '');
    // jsdom has no object URLs at all, and does not navigate either; what the
    // download anchor carries is checked in saveAsJpeg.test.ts.
    URL.createObjectURL = vi.fn(() => 'blob:generated') as never;
    URL.revokeObjectURL = vi.fn() as never;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(
        () => undefined,
    );
    render(<DownloadImageButton url={VIEW} />);
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

/**
 * Clicks the JPG button and settles everything the click set in motion: the
 * picture the button asked for is handed what the test decided about it.
 */
const clickAndSettle = (settle: (image: FakeImage) => void) => {
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    return act(async () => {
        settle(FakeImage.all[0]);
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
};

describe('DownloadImageButton', () => {
    it('says the picture could not be read when it never arrived', async () => {
        paintStub();

        await clickAndSettle((image) => image.fail());

        expect(toastError).toHaveBeenCalledWith(
            polyglot.t('controls.download_load_failed'),
        );
    });

    it('says the picture could not be re-encoded when the canvas refused', async () => {
        paintStub(null);

        await clickAndSettle((image) => image.finish(64, 64));

        expect(toastError).toHaveBeenCalledWith(
            polyglot.t('controls.download_encode_failed'),
        );
    });

    it('says nothing when the picture was saved', async () => {
        paintStub();

        await clickAndSettle((image) => image.finish(64, 64));

        expect(toastError).not.toHaveBeenCalled();
    });
});
