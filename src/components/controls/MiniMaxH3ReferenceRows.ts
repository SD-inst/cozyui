import { NodeRef, Workflow } from '../../api/graph';
import { insertGraph, getFreeNodeId } from '../../api/utils';
import { anchorFitFrames, FPS, referenceFitFrames } from './MiniMaxH3LatentAnchor';

/**
 * How a reference row is sized on its way into the conditioning node.
 *
 * Two rules live here, and both of them have already cost a broken render:
 *
 * - A row keeps the conditioning slot of its array index even when it is not
 *   wired, because the guide and anchor collectors address the same slots by
 *   index. Compacting the wiring would silently move every later reference.
 * - A row that is frozen into the sampler latent (`latent`) is carried at its
 *   natural size. The anchor chain scales the clip to the video canvas itself,
 *   so resampling it here first — with ImageScaleToTotalPixels rounding to
 *   multiples of 32, which moves the aspect — lands on the canvas as a crop,
 *   and the frozen frames stop lining up with the generated ones.
 */

export type TReferenceScaling = {
    /** The `ref_image_size` form value; only `scale` resamples anything. */
    mode: string;
    /** The `ref_megapixels` form value the scaled branch targets. */
    megapixels: number;
};

export type TReferenceImageRow = {
    image: string;
    skip?: boolean;
    latent?: boolean;
};

export type TReferenceVideoRow = {
    video: string;
    no_audio: boolean;
    /** Frames of the clip to keep (0 leaves it whole); the rung of the trim
     *  ladder it rounds to — up for a latent anchor, down otherwise. */
    trim: number;
    /** Take the clip tail instead of its head. */
    last: boolean;
    skip?: boolean;
    latent?: boolean;
};

export type TReferenceAudioRow = {
    audio: string;
    /** Seconds of the file to keep, 0 = the whole file. */
    trim?: number;
    /** Take the file's tail instead of its head. */
    last?: boolean;
    skip?: boolean;
    latent?: boolean;
    keyframe?: boolean;
    reference?: boolean;
};

/**
 * The reference size knob as a graph: scale the source when it is bigger than
 * the target, pass it through when it is not. `GetImageSize` reads the source
 * itself, so the decision is about pixel area and not about how many frames the
 * row happens to carry.
 */
const buildReferenceScaleChain = (
    api: Workflow,
    source: NodeRef,
    megapixels: number,
): NodeRef => {
    const base = insertGraph(api, {
        ':scale_mpx': {
            inputs: { value: megapixels },
            class_type: 'PrimitiveFloat',
            _meta: { title: 'Reference scaling mpx' },
        },
        ':size': {
            inputs: { image: source },
            class_type: 'GetImageSize',
            _meta: { title: 'Get Image Size' },
        },
        ':scale': {
            inputs: {
                upscale_method: 'lanczos',
                megapixels: [':scale_mpx', 0],
                resolution_steps: 32,
                image: source,
            },
            class_type: 'ImageScaleToTotalPixels',
            _meta: { title: 'Scale Image to Total Pixels' },
        },
        ':math': {
            inputs: {
                expression: 'a * b / 1024 / 1024 > c',
                'values.a': [':size', 0],
                'values.b': [':size', 1],
                'values.c': [':scale_mpx', 0],
            },
            class_type: 'ComfyMathExpression',
            _meta: { title: 'Math Expression' },
        },
        ':switch': {
            inputs: {
                switch: [':math', 2],
                on_false: source,
                on_true: [':scale', 0],
            },
            class_type: 'ComfySwitchNode',
            _meta: { title: 'If/Else Switch' },
        },
    });
    return [base + ':switch', 0];
};

export const applyReferenceImages = (
    api: Workflow,
    condNodeId: string,
    rows: TReferenceImageRow[],
    scaling: TReferenceScaling,
): void => {
    rows.forEach((row, idx) => {
        if (!row.image || row.skip) {
            return;
        }
        const imageNodeID = getFreeNodeId(api) + '';
        api[imageNodeID] = {
            inputs: { image: row.image },
            class_type: 'LoadImage',
            _meta: { title: 'Load Image' },
        };

        let output: NodeRef = [imageNodeID, 0];
        if (scaling.mode === 'scale' && !row.latent) {
            output = buildReferenceScaleChain(api, output, scaling.megapixels);
        }
        api[condNodeId].inputs['ref_images.ref_image_' + idx] = output;
    });
};

/**
 * One video row: load it, bring it to the tab frame rate, cut it to the length
 * the anchor plan asks for, and hand the result to the conditioning node —
 * scaled only when the row is not an anchor. The soundtrack follows the same
 * cut, so a trimmed row never carries the audio of the frames it dropped.
 */
export const applyReferenceVideos = (
    api: Workflow,
    condNodeId: string,
    rows: TReferenceVideoRow[],
    scaling: TReferenceScaling,
): void => {
    rows.forEach((row, idx) => {
        if (!row.video || row.skip) {
            return;
        }

        const base = insertGraph(api, {
            ':video': {
                inputs: {
                    file: '',
                    'video-preview': '',
                },
                class_type: 'LoadVideo',
                _meta: { title: 'Load Video' },
            },
            ':components': {
                inputs: {
                    video: [':video', 0],
                },
                class_type: 'GetVideoComponents',
                _meta: { title: 'Get Video Components' },
            },
            ':math': {
                inputs: {
                    expression: 'a != 24',
                    'values.a': [':components', 2],
                },
                class_type: 'ComfyMathExpression',
                _meta: { title: 'Math Expression' },
            },
            ':resample': {
                inputs: {
                    ckpt_name: 'rife_v4.26.safetensors',
                    fps_in: [':components', 2],
                    fps_out: FPS,
                    scale_factor: 1,
                    ensemble: true,
                    linearize: false,
                    lf_guardrail: false,
                    lf_sigma: 13,
                    source_pair_match: false,
                    match_a_cap: 0.02,
                    match_b_cap: 0.00784313725490196,
                    edge_band_lock: false,
                    tau_low: 0.0058823529411764705,
                    tau_high: 0.023529411764705882,
                    band_radius: 4,
                    band_soft_sigma: 2,
                    clear_cache_after_n_frames: 0,
                    frames: [':components', 0],
                },
                class_type: 'RIFE_FPS_Resample',
                _meta: { title: 'RIFE VFI FPS Resample' },
            },
            ':switch': {
                inputs: {
                    switch: [':math', 2],
                    on_false: [':components', 0],
                    on_true: [':resample', 0],
                },
                class_type: 'ComfySwitchNode',
                _meta: { title: 'If/Else Switch' },
            },
        });

        const componentsNodeID = base + ':components';
        api[base + ':video'].inputs.file = row.video;

        // Cut to the rung of the trim ladder the row's mechanism works from,
        // not to the raw slider value: a fit chain that comes up short repeats
        // frames to fill the gap, and those repeats get frozen along with
        // everything else. Which rung that is depends on what the row feeds —
        // the latent splice needs the length at or above the ask, while a row
        // that only conditions the model is cut to the one below it, since the
        // node drops the remainder of a longer clip without a word.
        const trimFrames =
            row.trim > 0
                ? row.latent
                    ? anchorFitFrames(row.trim)
                    : referenceFitFrames(row.trim)
                : 0;

        let frames: NodeRef = [base + ':switch', 0];
        if (trimFrames > 0) {
            const trimBase = insertGraph(api, {
                ':trim': {
                    inputs: {
                        batch_index: row.last ? -trimFrames : 0,
                        length: trimFrames,
                        image: frames,
                    },
                    class_type: 'ImageFromBatch',
                    _meta: { title: 'Trim Video' },
                },
            });
            frames = [trimBase + ':trim', 0];
        }

        let output = frames;
        if (scaling.mode === 'scale' && !row.latent) {
            output = buildReferenceScaleChain(api, output, scaling.megapixels);
        }
        api[condNodeId].inputs['ref_videos.ref_video_' + idx] = output;

        if (row.no_audio) {
            return;
        }
        let audio: NodeRef = [componentsNodeID, 1];
        if (trimFrames > 0) {
            const trimSeconds = trimFrames / FPS;
            const audioBase = insertGraph(api, {
                ':trim_audio': {
                    inputs: {
                        start_index: row.last ? -trimSeconds : 0,
                        duration: trimSeconds,
                        audio: [componentsNodeID, 1],
                    },
                    class_type: 'TrimAudioDuration',
                    _meta: { title: 'Trim Audio' },
                },
            });
            audio = [audioBase + ':trim_audio', 0];
        }
        api[condNodeId].inputs['ref_video_audios.ref_video_audio_' + idx] =
            audio;
    });
};

/**
 * One audio row: load it, cut it to the length the row asked for, and hand it
 * to the conditioning node. The cut is what the anchor splices, too (see
 * `anchorAudioRef`), so the window that gets frozen is exactly the stretch the
 * slider picked — and a row that trimmed nothing reaches the run whole.
 */
export const applyReferenceAudios = (
    api: Workflow,
    condNodeId: string,
    rows: TReferenceAudioRow[],
): void => {
    rows.forEach((row, idx) => {
        if (!row.audio || row.skip) {
            return;
        }
        const audioNodeID = getFreeNodeId(api) + '';
        api[audioNodeID] = {
            inputs: { audio: row.audio },
            class_type: 'LoadAudio',
            _meta: { title: 'Load Audio' },
        };
        let audio: NodeRef = [audioNodeID, 0];
        if (row.trim && row.trim > 0) {
            const trimBase = insertGraph(api, {
                ':trim_audio': {
                    inputs: {
                        start_index: row.last ? -row.trim : 0,
                        duration: row.trim,
                        audio,
                    },
                    class_type: 'TrimAudioDuration',
                    _meta: { title: 'Trim Audio' },
                },
            });
            audio = [trimBase + ':trim_audio', 0];
        }
        api[condNodeId].inputs['ref_audios.ref_audio_' + idx] = audio;
    });
};
