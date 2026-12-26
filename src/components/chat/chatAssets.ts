import { ext } from '../controls/fileExts';
import { UploadType } from '../controls/UploadType';

/**
 * A form field whose file the chat attaches to the first message.
 */
export type mediaFieldType = {
    name: string;
    kind: 'image' | 'video' | 'audio';
    /** For array fields: the entry property holding the filename. */
    itemField?: string;
    /**
     * The item's id is a ref-mod id. A mod conditions the run through latents
     * alone, so nothing of it is ever attached: the model is shown no cover,
     * and the field only says which rows lend a `<Subject N>`.
     */
    idbMod?: boolean;
};

/**
 * One file the model is actually given, in the order it is given.
 *
 * This is the answer to "which attachment is the Nth one", and both halves of
 * the chat need it: `ChatComponent` to build the request, and the first-message
 * transform to say which attachment a caption label stands for. Two
 * implementations of that filter is how a label came to name the wrong
 * thumbnail, so there is exactly one, here.
 */
export type ChatAttachment = {
    /** The `mediaFieldType.name` the file came from. */
    field: string;
    /** Its index in the form array; 0 for a single-value field. */
    row: number;
    kind: 'image' | 'video' | 'audio';
    filename: string;
    /** 1-based among the attachments of this kind, in message order. */
    position: number;
};

const isVideoFile = (filename: string): boolean =>
    ext[UploadType.VIDEO].some((e) => filename.toLowerCase().endsWith(e));

const isAudioFile = (filename: string): boolean =>
    ext[UploadType.AUDIO].some((e) => filename.toLowerCase().endsWith(e));

/**
 * The files a dialog's first message carries, resolved from the form.
 *
 * `values` is keyed by form field name. A row is dropped when the user hid it
 * from the chat, when it names no file, when an image field holds a video or an
 * audio file (the model would be shown a still of neither), when the provider
 * was not told it takes that modality, and when the field holds reference mods.
 *
 * A mod is dropped because a caption may never name it: the run consumes it as
 * latents appended after the prompt is tokenized, so it has no presentation
 * slot. An attached asset the model must not cite is not a neutral omission —
 * it is an asset the model will account for anyway, as "the 1st image" when the
 * wording lets it and as "image 4" when the wording does not.
 */
export const resolveAttachments = (
    fields: mediaFieldType[],
    values: Record<string, unknown>,
    {
        supportsVideo = false,
        supportsAudio = false,
    }: {
        supportsVideo?: boolean;
        supportsAudio?: boolean;
    } = {},
): ChatAttachment[] => {
    const attachments: ChatAttachment[] = [];
    fields.forEach((field) => {
        if (
            field.idbMod ||
            (field.kind === 'video' && !supportsVideo) ||
            (field.kind === 'audio' && !supportsAudio)
        ) {
            return;
        }
        const value = values[field.name];
        const entries = Array.isArray(value) ? value : [value];
        entries.forEach((entry: any, row) => {
            if (entry?.skip_chat) {
                return;
            }
            const filename = field.itemField ? entry?.[field.itemField] : entry;
            if (typeof filename !== 'string' || !filename.length) {
                return;
            }
            if (
                field.kind === 'image' &&
                (isVideoFile(filename) || isAudioFile(filename))
            ) {
                return;
            }
            attachments.push({
                field: field.name,
                row,
                kind: field.kind,
                filename,
                position:
                    attachments.filter((a) => a.kind === field.kind).length + 1,
            });
        });
    });
    return attachments;
};

/** The attachment a form row ended up as, if the model was given it at all. */
export const attachmentOf = (
    attachments: ChatAttachment[],
    field: string,
    row: number,
): ChatAttachment | undefined =>
    attachments.find((a) => a.field === field && a.row === row);

/**
 * Where in the message to look for an attachment.
 *
 * A preposition, never a noun phrase: a caption lists its sources as
 * "the young woman in <Picture 1>, <Picture 2>", and a right-hand side that
 * reads like an asset — `the 1st image of this message` — lands in exactly
 * that slot and leaks into the prompt the user gets. `in image 1` cannot be
 * read as a source, because it is not a thing.
 */
export const here = (attachment: ChatAttachment): string =>
    `in ${attachment.kind} ${attachment.position}`;

/** A line of the mapping: a caption label and where its file is. */
export type AssetLine = {
    label: string;
    /** Where the file is, or that it is not in the message at all. */
    what: string;
    /** A role worth naming, such as `the first frame of the video`. */
    role?: string;
};

/**
 * The mapping section: every caption label this task has, and where its file
 * is.
 *
 * A caption cites its assets as `<Picture N>`, `<Video N>`, `<Audio N>`, and
 * those numbers are fixed by the generation graph, not by the order the chat
 * happened to attach things in: a reference mod conditions the video model
 * through latents alone and never enters the encoder's presentation, so it owns
 * no label, while the soundtrack of a reference video does own an `<Audio N>`.
 * Asking the model to work that out from a description of the rules is the part
 * it got wrong, so the arithmetic is done here and the answer is handed to it —
 * one label per line, in the order the labels are numbered.
 *
 * Every line is a `//` comment, the marker this app already uses for the state
 * of the form that travels with a prompt and never belongs to the answer. What
 * the section says is where to look, and a note about the message has no
 * business being a sentence of the caption.
 */
export const buildAssetMapping = (lines: AssetLine[]): string =>
    lines.length
        ? [
              '// mapping:',
              ...lines.map((line) =>
                  line.role
                      ? `// ${line.label} = ${line.what} (${line.role})`
                      : `// ${line.label} = ${line.what}`,
              ),
          ].join('\n')
        : '';
