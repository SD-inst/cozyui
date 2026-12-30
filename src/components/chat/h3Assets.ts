import { type TRefEntry } from '../controls/MiniMaxH3KeyframeHandler';
import { keepsReference } from '../controls/MiniMaxH3ReferenceWiring';
import {
    attachmentOf,
    buildAssetMapping,
    here,
    type AssetLine,
    type ChatAttachment,
    type mediaFieldType,
} from './chatAssets';

/**
 * Which form fields hold the assets of one H3 task.
 *
 * Every H3 tab wires a different subset, and the labels a caption may use
 * follow the wiring and not the chat: the conditioning node of the video and
 * audio tabs (`MiniMaxH3ReferenceToVideo`) presents the reference pictures,
 * then the reference videos — a soundtrack taking an `<Audio N>` right before
 * the `<Video N>` it belongs to — then the standalone audio, all numbered per
 * type in that order. A reference mod never reaches that presentation at all:
 * it is folded into the conditioning after the prompt has been tokenized, so it
 * owns no label and is not attached either.
 */
export type h3AssetFieldsType = {
    /** The `ModArrayInput` field. Its rows lend a `<Subject N>` each. */
    mods?: string;
    /** The `ReferenceImages` field. Its rows are `<Picture N>`. */
    images?: string;
    /** The `ReferenceVideos` field. Its rows are `<Video N>` plus a soundtrack. */
    videos?: string;
    /** The `ReferenceAudio` field. Its rows are the trailing `<Audio N>`. */
    audios?: string;
    /** The I2V keyframes: the leading pictures of the run's presentation. */
    firstFrame?: string;
    lastFrame?: string;
};

/**
 * The `ModArrayInput` field as the chat sees it.
 *
 * A mod is a bundle of frames the run consumes as latents, and a caption has no
 * label that could point at it — so the chat attaches none of it and the mapping
 * says nothing about it. What a mod lends the caption is a `<Subject N>`, which
 * the prompt defines. Every tab names the field `refmods` (it is the control
 * every tab with mods declares), so the tabs cannot disagree about its name.
 */
export const h3ModsMediaField: mediaFieldType = {
    name: 'refmods',
    kind: 'image',
    itemField: 'id',
    idbMod: true,
};

/**
 * The rows of an asset field, in the shape the generation handlers read them,
 * so the rules below read exactly what the run reads.
 */
const rowsOf = (
    values: Record<string, unknown>,
    name?: string,
): TRefEntry[] => (name ? (values[name] as TRefEntry[] | undefined) ?? [] : []);

/** A reference the run presents, in the order it numbers them. */
type Slot = {
    label: string;
    /** The form row the file comes from, when the slot is a file at all. */
    source?: { field: string; row: number };
    /**
     * What the label is, in place of a place: the role of a keyframe, the sound
     * a video carries, a file the message does not carry.
     */
    what?: string;
    /** Stated even where its place is the obvious one, because a role is not a place. */
    always?: boolean;
};

/**
 * A reference the message does not carry: the caption still cites it, and the
 * only thing it can be written from is the description.
 */
const FROM_DESCRIPTION = 'from the description alone';

/**
 * The labels whose place the model cannot count out.
 *
 * The chat attaches exactly the assets that own a label, in the order the run
 * presents them, so the N-th image of the message is `<Picture N>` and a mapping
 * that said so again would only repeat what the model already sees. This lists
 * the cases counting gets wrong: the sound a video carries, which takes an
 * `<Audio N>` before the video it belongs to; a file the run wires but the
 * message does not carry; every label behind either of those, whose number has
 * moved off its attachment; and what a keyframe is, which no order tells. A
 * label with no line is the obvious one.
 */
export const buildH3AssetLines = (
    assets: h3AssetFieldsType,
    values: Record<string, unknown>,
    attachments: ChatAttachment[],
): AssetLine[] => {
    const pictures: Slot[] = [];
    // An I2V keyframe is the first thing the run conditions on, and which end of
    // the video it is comes from the wiring, not from the order of attachments.
    const keyframe = (field?: string, role?: string) => {
        if (!field || typeof values[field] !== 'string' || !values[field]) {
            return;
        }
        pictures.push({
            label: `<Picture ${pictures.length + 1}>`,
            source: { field, row: 0 },
            what: role,
            always: true,
        });
    };
    keyframe(assets.firstFrame, 'the first frame of the video');
    keyframe(assets.lastFrame, 'the last frame of the video');
    const imageField = assets.images as string;
    rowsOf(values, assets.images).forEach((row, idx) => {
        // A row that only anchors is handed to the sampler and never enters the
        // encoder's presentation: no label, and `resolveAttachments` does not
        // attach it either, so it shifts no number.
        if (!row?.image || row.skip || !keepsReference(row)) {
            return;
        }
        pictures.push({
            label: `<Picture ${pictures.length + 1}>`,
            source: { field: imageField, row: idx },
        });
    });

    const videos: Slot[] = [];
    const audio: Slot[] = [];
    const videoField = assets.videos as string;
    rowsOf(values, assets.videos).forEach((row, idx) => {
        if (!row?.video || row.skip || !keepsReference(row)) {
            return;
        }
        const label = `<Video ${videos.length + 1}>`;
        videos.push({ label, source: { field: videoField, row: idx } });
        if (!row.no_audio) {
            // The run presents the soundtrack just before its video, on the same
            // counter as the standalone files — a number no attachment accounts
            // for.
            audio.push({
                label: `<Audio ${audio.length + 1}>`,
                what: `in the soundtrack of ${label}`,
            });
        }
    });
    const audioField = assets.audios as string;
    rowsOf(values, assets.audios).forEach((row, idx) => {
        // Same rule as the pictures and the clips: a row that only anchors is
        // handed to the sampler and never enters the encoder's presentation, so
        // it owns no label — and `resolveAttachments` does not attach it either.
        if (!row?.audio || row.skip || !keepsReference(row)) {
            return;
        }
        // The description counts these files itself — "audio file 1" — and the
        // mapping names them the same way, since the number the caption cites
        // has already moved past the video soundtracks. Only a standalone file
        // has a row behind it, so counting rows counts files.
        const fileNumber = audio.filter((slot) => slot.source).length + 1;
        audio.push({
            label: `<Audio ${audio.length + 1}>`,
            source: { field: audioField, row: idx },
            what: `audio file ${fileNumber} of the description`,
        });
    });

    const listed = (slots: Slot[]): AssetLine[] => {
        const lines: AssetLine[] = [];
        slots.forEach((slot, index) => {
            const attachment = slot.source
                ? attachmentOf(attachments, slot.source.field, slot.source.row)
                : undefined;
            const obvious =
                !slot.always && attachment && attachment.position === index + 1;
            if (obvious) {
                return;
            }
            lines.push({
                label: slot.label,
                what:
                    slot.always || !attachment
                        ? (slot.what ?? FROM_DESCRIPTION)
                        : here(attachment),
            });
        });
        return lines;
    };

    return [...listed(pictures), ...listed(videos), ...listed(audio)];
};

export const buildH3AssetMapping = (
    assets: h3AssetFieldsType,
    values: Record<string, unknown>,
    attachments: ChatAttachment[],
): string => buildAssetMapping(buildH3AssetLines(assets, values, attachments));
