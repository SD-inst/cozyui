import { InputValue, isNodeRef, NodeRef, Workflow, WorkflowNode } from '../../api/graph';
import { insertGraph } from '../../api/utils';
import { controlType } from '../../redux/config';

export type TValue = {
    enabled: boolean;
    /** The temporal upscaler's motion mode (its COMBO value verbatim). */
    motion_mode: string;
    /** How the 4x motion mode is reached: auto, native_4x or cascaded_2x2. */
    four_x_method: string;
    /** Latent sharpening applied by the temporal upscaler (0–0.6). */
    latent_sharpen: number;
    /** The pass-2 schedule of the repair denoise. */
    scheduler: string;
    /** The pass-2 schedule length. */
    total_steps: number;
    /** The repair denoise strength (the schedule's `inject`). */
    inject: number;
    /** Sharpening applied by the temporal VAE decode (0–0.4). */
    post_sharpen: number;
};

/** The de-smear temporal upscaler checkpoint (the only one the node offers). */
const CHECKPOINT =
    'minimax_h3_temporal_upscaler_4x_desmear_v2_bf16.safetensors';
/**
 * The spatial checkpoint the reference workflow pairs with the de-smear
 * upscaler — the same 3D latent upscaler the latent-upscale pass uses.
 */
const SPATIAL_CHECKPOINT = 'minimax_h3_latent_upscaler_3d_fp16.safetensors';

/**
 * Reads the guider that feeds the sampler `samplerID` (sampler → guider).
 */
const guiderOfSampler = (
    api: Workflow,
    samplerID: string,
): WorkflowNode | undefined => {
    const guiderRef = api[samplerID]?.inputs.guider;
    if (!isNodeRef(guiderRef)) {
        return undefined;
    }
    return api[guiderRef[0]];
};

/**
 * Inserts the de-smear sub-graph and rewires the video path to it. Pure
 * (operates on the `api` object) so it can be unit-tested.
 *
 * Wiring, mirroring the reference workflow:
 * - `MiniMaxH3TemporalUpscaler` takes the latent that currently feeds the video
 *   VAE decode — the base sampler's output, or the latent-upscale sampler's
 *   output when the upscaler is active (its handler runs first) — and the
 *   conditioning of the guider that sampler ran on, so the conditioning always
 *   matches the latent (upscaled resolution when upscaled, RefMod-applied when
 *   refmods are active).
 * - The motion window is cropped (`MiniMaxH3CropMotionWindow`), repaired by a
 *   second `SamplerCustomAdvanced` on the DMAD re-noise sampler with the
 *   upscale schedule's sigmas, and merged back over the untouched frames
 *   (`MiniMaxH3MergeMotionWindow`). The repair pass reuses the noise of the
 *   sampler that produced the latent (the main seed), falling back to the
 *   configured base sampler when the producer is not a sampler (the audio
 *   refiner's output, which carries no guider/noise of its own).
 * - `MiniMaxH3TemporalVAEDecode` replaces the video VAE decode; the audio
 *   decode is left untouched — the audio stays as it was.
 *
 * Every consumer of the old decode's output follows the new decode — the
 * `CreateVideo` node and, in image mode, the single-frame override's
 * `ImageFromBatch` — so no stale reference to the plain decode is left behind.
 */
export const applyDeSmear = (
    api: Workflow,
    value: TValue,
    control: controlType,
): void => {
    if (!value?.enabled) {
        return;
    }
    const {
        video_vae_decode_node_id,
        guider_node_id,
        sampler_node_id,
        vae_node_id,
    } = control;
    if (
        !video_vae_decode_node_id ||
        !guider_node_id ||
        !sampler_node_id ||
        !vae_node_id
    ) {
        return;
    }
    const videoDecode = api[video_vae_decode_node_id];
    if (!videoDecode) {
        return;
    }
    const latent = videoDecode.inputs.samples;
    if (!isNodeRef(latent)) {
        return;
    }
    const producer = api[latent[0]];
    const guider =
        guiderOfSampler(api, latent[0]) ?? api[guider_node_id];
    const model: InputValue | undefined =
        guider?.inputs.model ?? api[guider_node_id]?.inputs.model;
    const conditioning: InputValue | undefined =
        guider?.inputs.conditioning ??
        api[guider_node_id]?.inputs.conditioning;
    if (!model || !conditioning || !isNodeRef(conditioning)) {
        return;
    }
    // The repair pass reuses the noise of the sampler that produced the latent;
    // when the producer carries no noise of its own (the audio refiner), it
    // falls back to the configured base sampler's noise.
    const noise: InputValue | undefined = isNodeRef(producer?.inputs.noise)
        ? producer.inputs.noise
        : api[sampler_node_id]?.inputs.noise;
    if (!noise || !isNodeRef(noise)) {
        return;
    }

    const graph: Workflow = {
        ':upscaler': {
            inputs: {
                samples: latent,
                conditioning,
                checkpoint: CHECKPOINT,
                motion_mode: value.motion_mode,
                spatial_scale: 1,
                spatial_checkpoint: SPATIAL_CHECKPOINT,
                four_x_method: value.four_x_method,
                latent_sharpen: value.latent_sharpen,
                hold_map_override: '',
            },
            class_type: 'MiniMaxH3TemporalUpscaler',
            _meta: { title: 'MiniMax H3 Temporal Upscaler (De-Smear)' },
        },
        ':crop': {
            inputs: {
                handle_blocks: 1,
                samples: [':upscaler', 0],
                conditioning: [':upscaler', 1],
            },
            class_type: 'MiniMaxH3CropMotionWindow',
            _meta: { title: 'MiniMax H3 Crop Motion Window' },
        },
        ':schedule': {
            inputs: {
                model,
                scheduler: value.scheduler,
                total_steps: value.total_steps,
                inject: value.inject,
                skip_if_unmasked: true,
            },
            class_type: 'MiniMaxH3UpscaleSchedule',
            _meta: { title: 'MiniMax H3 Pass-2 Schedule (Auto-Skip)' },
        },
        ':guider': {
            inputs: {
                model,
                conditioning: [':crop', 1],
            },
            class_type: 'BasicGuider',
            _meta: { title: 'Pass 2 Guider' },
        },
        ':renoise': {
            inputs: { s_noise: 1 },
            class_type: 'MiniMaxH3DMADReNoiseSampler',
            _meta: { title: 'Pass 2 Sampler (DMAD Re-Noise)' },
        },
        ':pass2': {
            inputs: {
                noise,
                guider: [':guider', 0],
                sampler: [':renoise', 0],
                sigmas: [':schedule', 0],
                latent_image: [':crop', 0],
            },
            class_type: 'SamplerCustomAdvanced',
            _meta: { title: 'Pass 2 Sample (2-Step Repair / 0-Step Skip)' },
        },
        ':merge': {
            inputs: {
                full_samples: [':upscaler', 0],
                sampled_crop: [':pass2', 0],
                stitch_plan: [':crop', 2],
            },
            class_type: 'MiniMaxH3MergeMotionWindow',
            _meta: { title: 'MiniMax H3 Merge Motion Window' },
        },
        ':decode': {
            inputs: {
                hold_map: [':upscaler', 2],
                trim_tail_padding: true,
                unload_models_first: true,
                post_sharpen: value.post_sharpen,
                samples: [':merge', 0],
                vae: [vae_node_id, 0],
            },
            class_type: 'MiniMaxH3TemporalVAEDecode',
            _meta: { title: 'MiniMax H3 Temporal VAE Decode' },
        },
    };
    const baseID = insertGraph(api, graph);
    const decodeRef: NodeRef = [baseID + ':decode', 0];

    // Every consumer of the plain video decode's output follows the temporal
    // decode: the CreateVideo node, and in image mode the single-frame
    // override's ImageFromBatch, which taps the decode output directly.
    for (const node of Object.values(api)) {
        for (const [field, input] of Object.entries(node.inputs)) {
            if (
                isNodeRef(input) &&
                input[0] === video_vae_decode_node_id &&
                input[1] === 0
            ) {
                node.inputs[field] = decodeRef;
            }
        }
    }
};