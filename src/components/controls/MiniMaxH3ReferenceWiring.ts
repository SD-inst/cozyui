import { Workflow } from '../../api/graph';
import { controlType } from '../../redux/config';
import { TRefEntry } from './MiniMaxH3KeyframeHandler';

/**
 * Whether a reference row has to stay wired into the conditioning node.
 *
 * A row that is a keyframe guide or a latent anchor already reaches the model:
 * the guide is handed to `MiniMaxH3AddGuide`, the anchor is VAE-encoded into
 * the sampler latent. Wiring the same clip into the reference inputs on top of
 * that tells the model to reproduce the very clip it was just told to continue
 * from, and pays for the attention context to do it, so the reference drops
 * out on its own. `reference` puts it back for whoever wants both.
 *
 * A row that is neither can only be a reference: dropping the wiring there
 * would silently discard an asset the user just added, with no hint of why it
 * vanished. That case keeps the wiring and is not offered the choice — skipping
 * the row is how a row stops being used at all.
 */
export const keepsReference = (entry: TRefEntry): boolean =>
    !(entry.keyframe || entry.latent) || entry.reference === true;

/**
 * Removes the reference wiring of the rows that only anchor.
 *
 * This runs as the last control of the generation, after every handler that
 * reads the reference inputs back: both sampling passes dig the anchor source
 * out of the conditioning node (`anchorSourceRef` / `anchorAudioRef`), so the
 * clip stays reachable while it is being encoded and is absent only from what
 * the model is finally given. The LoadVideo / LoadImage / LoadAudio chain
 * survives either way — the anchor chain consumes it — so the file preflight
 * still counts the upload as used.
 */
export const applyReferenceWiring = (
    api: Workflow,
    control: controlType,
    images: TRefEntry[],
    videos: TRefEntry[],
    audios?: TRefEntry[],
): void => {
    const node = control.cond_node_id ? api[control.cond_node_id] : undefined;
    if (!node) {
        return;
    }
    (images || []).forEach((entry, index) => {
        if (!keepsReference(entry)) {
            delete node.inputs['ref_images.ref_image_' + index];
        }
    });
    (videos || []).forEach((entry, index) => {
        if (keepsReference(entry)) {
            return;
        }
        delete node.inputs['ref_videos.ref_video_' + index];
        delete node.inputs['ref_video_audios.ref_video_audio_' + index];
    });
    (audios || []).forEach((entry, index) => {
        if (!keepsReference(entry)) {
            delete node.inputs['ref_audios.ref_audio_' + index];
        }
    });
};
