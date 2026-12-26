import { keepsReference } from '../controls/MiniMaxH3ReferenceWiring';
import { type TRefEntry } from '../controls/MiniMaxH3KeyframeHandler';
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
 * owns no asset label and only ever lends its content to a `<Subject N>`.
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
 * label that could point at it — so the chat attaches none of it, and the
 * mapping only declares the `<Subject N>` each mod lends. Every tab names the
 * field `refmods` (it is the control every tab with mods declares), so one
 * constant serves them all and the tabs cannot disagree about its name.
 */
export const h3ModsMediaField: mediaFieldType = {
    name: 'refmods',
    kind: 'image',
    itemField: 'id',
    idbMod: true,
};

/**
 * The rows of an asset field, in the shape the generation handlers read them,
 * so the label rules below read exactly what the run reads.
 */
const rowsOf = (
    values: Record<string, unknown>,
    name?: string,
): TRefEntry[] => (name ? (values[name] as TRefEntry[] | undefined) ?? [] : []);

/**
 * A reference the run conditions on that this message does not carry. Stated as
 * a predicate: the model may say a label is missing, but there is no noun here
 * for it to put into a caption's list of sources.
 */
const NOT_IN_MESSAGE = 'not in this message';

/**
 * The labels this task has, and the file each one names.
 *
 * `attachments` is what the model was given, which is not the same list: a row
 * hidden from the chat still conditions the run and still owns a label, while a
 * mod's cover is attached without owning one. Both halves are stated per label,
 * so the model is never asked to reconcile them — reconciling them is the
 * arithmetic that used to come out wrong.
 */
export const buildH3AssetLines = (
    assets: h3AssetFieldsType,
    values: Record<string, unknown>,
    attachments: ChatAttachment[],
    modKinds: Record<string, string>,
): AssetLine[] => {
    // Where in the message to look for a form row, when it is in the message.
    const seen = (name: string, row: number): string | undefined => {
        const attachment = attachmentOf(attachments, name, row);
        return attachment ? here(attachment) : undefined;
    };

    // Subjects first, as `subject_definitions:` opens the answer.
    const subjects: AssetLine[] = [];
    let subject = 0;
    rowsOf(values, assets.mods).forEach((row) => {
        // An audio mod carries nothing visible, so it lends no subject.
        if (!row?.id || row.skip || modKinds[row.id] === 'audio') {
            return;
        }
        subject += 1;
        subjects.push({
            label: `<Subject ${subject}>`,
            // Never attached: a mod is latents the caption cannot point at.
            what: NOT_IN_MESSAGE,
        });
    });

    const pictures: AssetLine[] = [];
    let picture = 0;
    // An I2V keyframe is the first thing the run conditions on, and its number
    // says which end of the video it is.
    const keyframe = (name?: string, role?: string) => {
        if (!name || typeof values[name] !== 'string' || !values[name]) {
            return;
        }
        picture += 1;
        pictures.push({
            label: `<Picture ${picture}>`,
            what: seen(name, 0) ?? NOT_IN_MESSAGE,
            role,
        });
    };
    keyframe(assets.firstFrame, 'the first frame of the video');
    keyframe(assets.lastFrame, 'the last frame of the video');
    rowsOf(values, assets.images).forEach((row, idx) => {
        // A row that only anchors never reaches the encoder's presentation: its
        // wiring is removed as the run is assembled, so it owns no label either.
        if (!row?.image || row.skip || !keepsReference(row)) {
            return;
        }
        picture += 1;
        pictures.push({
            label: `<Picture ${picture}>`,
            what: seen(assets.images as string, idx) ?? NOT_IN_MESSAGE,
        });
    });

    const media: AssetLine[] = [];
    let video = 0;
    let audio = 0;
    rowsOf(values, assets.videos).forEach((row, idx) => {
        // Same as for a picture: a row that only anchors loses both its
        // reference wiring and its soundtrack wiring.
        if (!row?.video || row.skip || !keepsReference(row)) {
            return;
        }
        video += 1;
        const label = `<Video ${video}>`;
        if (!row.no_audio) {
            audio += 1;
            media.push({
                label: `<Audio ${audio}>`,
                what: `in the soundtrack of ${label}`,
            });
        }
        media.push({
            label,
            what: seen(assets.videos as string, idx) ?? NOT_IN_MESSAGE,
        });
    });
    // Standalone audio closes the run's presentation, and the description names
    // it the same way — "audio file 1" — so that number is spelled out too.
    let standalone = 0;
    rowsOf(values, assets.audios).forEach((row, idx) => {
        if (!row?.audio || row.skip) {
            return;
        }
        standalone += 1;
        audio += 1;
        media.push({
            label: `<Audio ${audio}>`,
            what:
                seen(assets.audios as string, idx) ??
                `${NOT_IN_MESSAGE} (audio file ${standalone})`,
        });
    });

    return [...subjects, ...pictures, ...media];
};

export const buildH3AssetMapping = (
    assets: h3AssetFieldsType,
    values: Record<string, unknown>,
    attachments: ChatAttachment[],
    modKinds: Record<string, string>,
): string =>
    buildAssetMapping(buildH3AssetLines(assets, values, attachments, modKinds));
