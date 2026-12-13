import { NodeRef, Workflow } from '../../api/graph';
import { insertGraph } from '../../api/utils';
import { controlType } from '../../redux/config';

/** One row of the Qwen Image Edit array. */
export type QwenReferenceEntry = {
    image: string;
    size: number;
    skip?: boolean;
};

/**
 * Wire the Qwen Image Edit array into the run.
 *
 * Every active row gets its own `LoadImage` → `ImageScaleToTotalPixels` pair
 * and is offered to both conditionings under `image<row number>`. The number
 * comes from the row, not from the count of pictures: both conditionings are
 * numbered the same way, so a skipped row keeps its number rather than closing
 * the gap, and the prompt can keep naming a picture by the row it sits in.
 *
 * The first **active** row is also the picture being edited — it is what the
 * `VAEEncode` feeds the latent the sampler starts from. Taking it by row index
 * instead of by activeness leaves the encoder pointing at the placeholder the
 * workflow ships with (`pixels` names a node the file never defines, because
 * the picture is meant to arrive from this handler): with the first row empty
 * or skipped while a later row holds a picture, the run reaches ComfyUI with a
 * reference to a node that exists nowhere.
 *
 * Config control fields: `positive_node_id`, `negative_node_id`,
 * `vae_encode_node_id`.
 */
export const applyQwenReferenceImages = (
    api: Workflow,
    entries: QwenReferenceEntry[] | undefined,
    control: controlType,
): void => {
    const positive = control.positive_node_id;
    const negative = control.negative_node_id;
    const encode = control.vae_encode_node_id;
    if (!entries?.length || !positive || !negative || !encode) {
        return;
    }
    let edited: NodeRef | undefined;
    entries.forEach((entry, idx) => {
        if (!entry.image || entry.skip) {
            return;
        }
        const graph = {
            ':1': {
                inputs: {
                    image: entry.image,
                },
                class_type: 'LoadImage',
                _meta: {
                    title: 'Load Image',
                },
            },
            ':2': {
                inputs: {
                    upscale_method: 'lanczos',
                    megapixels: entry.size,
                    resolution_steps: 1,
                    image: [':1', 0],
                },
                class_type: 'ImageScaleToTotalPixels',
                _meta: {
                    title: 'Scale Image to Total Pixels',
                },
            },
        };
        const base = insertGraph(api, graph);
        const output: NodeRef = [base + ':2', 0];
        api[positive].inputs['image' + (idx + 1)] = output;
        api[negative].inputs['image' + (idx + 1)] = output;
        edited ??= output;
    });
    if (edited) {
        api[encode].inputs.pixels = edited;
    }
};
