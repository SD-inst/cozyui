/**
 * The frame index of a live-preview frame, or `null` for any other binary
 * message on the ComfyUI WebSocket.
 *
 * ComfyUI multiplexes several binary event kinds onto the one `/ws` socket.
 * Each message starts with a 4-byte event id (`protocol.BinaryEventTypes`:
 * 1 preview image, 2 unencoded preview, 3 progress text, 4 preview with
 * metadata), and the layout of what follows belongs to whoever sent it.
 *
 * One of them is the frame this app draws — VideoHelperSuite's latent preview,
 * whose payload is the magic `1`, another `1`, the index of the frame, the node
 * id padded to 16 bytes, and the JPEG after that: `PREVIEW_HEADER_BYTES` of
 * header. Every other kind has a payload of its own size, and it can be tiny.
 * The progress text a `TextGenerate` node streams while it writes a caption —
 * the prompt upsampler of both P-H3 image tabs — is a 4-byte node-id length,
 * the node id, and the text decoded so far; the first chunk is usually empty or
 * a single character, so the whole message is ten bytes. Reading a fixed header
 * off that reads past the end of the buffer: `DataView.getUint32` throws, the
 * exception escapes the `onmessage` handler, and the page is taken down in the
 * middle of a generation.
 */
export const PREVIEW_HEADER_BYTES = 32;

/**
 * `frame` is the whole message, event id included. The one length test covers
 * both the header reads and the picture the caller slices off at 32: a frame
 * that ends before the picture begins is not a frame.
 */
export const previewFrameIndex = (frame: ArrayBuffer): number | null => {
    if (frame.byteLength < PREVIEW_HEADER_BYTES) {
        return null;
    }
    const header = new DataView(frame, 0, 16);
    if (
        header.getUint32(0) !== 1 ||
        header.getUint32(4) !== 1 ||
        header.getUint32(8) !== 1
    ) {
        return null;
    }
    return header.getUint32(12);
};
