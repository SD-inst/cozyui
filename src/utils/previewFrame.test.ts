import { describe, expect, it } from 'vitest';
import { PREVIEW_HEADER_BYTES, previewFrameIndex } from './previewFrame';

// The byte layouts below are transcribed from the senders, not invented:
// `server.PromptServer.encode_bytes` prefixes every binary message with the
// event id, `VideoHelperSuite/latent_preview.py` builds the preview frame, and
// `server.send_progress_text` builds the text chunk a `TextGenerate` streams.
const message = (bytes: number[]): ArrayBuffer => {
    const buffer = new ArrayBuffer(bytes.length);
    new Uint8Array(buffer).set(bytes);
    return buffer;
};

const u32 = (n: number): number[] => [
    (n >>> 24) & 0xff,
    (n >>> 16) & 0xff,
    (n >>> 8) & 0xff,
    n & 0xff,
];

const ascii = (s: string): number[] =>
    Array.from(s, (c) => c.charCodeAt(0));

/** A latent-preview frame: event 1, `1`, `1`, the frame index, the node id
 *  padded to 16 bytes, then the JPEG. */
const previewFrame = (
    idx: number,
    nodeId: string,
    image: number[],
): ArrayBuffer =>
    message([
        ...u32(1),
        ...u32(1),
        ...u32(1),
        ...u32(idx),
        ...ascii(nodeId),
        ...new Array(16 - nodeId.length).fill(0),
        ...image,
    ]);

/** A progress-text chunk: event 3, the node id length, the node id, the text
 *  decoded so far — as sent to a client that never asked for the prompt id. */
const textChunk = (nodeId: string, chunk: string): ArrayBuffer =>
    message([...u32(3), ...u32(nodeId.length), ...ascii(nodeId), ...ascii(chunk)]);

describe('previewFrameIndex', () => {
    it('reads the index of a latent-preview frame', () => {
        expect(previewFrameIndex(previewFrame(7, '105:14', [0xff, 0xd8]))).toBe(
            7,
        );
    });

    it('reads a frame whose picture starts on the last header byte', () => {
        const frame = previewFrame(0, '16', []);
        expect(frame.byteLength).toBe(PREVIEW_HEADER_BYTES);
        expect(previewFrameIndex(frame)).toBe(0);
    });

    it('is null for a short text chunk, the frame that used to throw', () => {
        // The first chunk of a streamed caption is usually empty or a single
        // character: 4 event bytes, 4 for the node-id length, 2 for the node id
        // and that chunk — ten or eleven bytes, so the third int of a preview
        // header is past the end of the buffer and getUint32 throws.
        for (const chunk of ['', 'a']) {
            const frame = textChunk('25', chunk);
            expect(frame.byteLength).toBeLessThan(12);
            expect(previewFrameIndex(frame)).toBeNull();
        }
    });

    it('is null for a text chunk of any other length', () => {
        for (const chunk of ['ing', ' the ', '。\n', 'a'.repeat(700)]) {
            expect(previewFrameIndex(textChunk('25', chunk))).toBeNull();
        }
    });

    it('is null for a preview message of another kind', () => {
        // ComfyUI's own preview: event 1, the image type, then the JPEG —
        // three header ints, but the third one is the JPEG magic.
        expect(
            previewFrameIndex(
                message([
                    ...u32(1),
                    ...u32(1),
                    0xff,
                    0xd8,
                    0xff,
                    0xdb,
                    ...new Array(40).fill(0),
                ]),
            ),
        ).toBeNull();
    });

    it('is null for a truncated frame', () => {
        expect(previewFrameIndex(message([]))).toBeNull();
        expect(previewFrameIndex(message(u32(1)))).toBeNull();
    });
});
