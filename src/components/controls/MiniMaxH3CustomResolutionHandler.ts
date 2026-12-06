import { Workflow, isNodeRef } from '../../api/graph';
import { controlType } from '../../redux/config';

/**
 * The value of the custom-resolution control: the toggle plus the canvas the
 * user picked when it is on.
 */
export type MiniMaxH3CustomResolutionValue = {
    enabled?: boolean;
    width?: number;
    height?: number;
};

/**
 * H3 canvas sizes are multiples of 32 — the resolution node the tabs replace
 * rounds to the same, and the upscale pass aligns to 32 as well.
 */
export const H3_SIZE_MULTIPLE = 32;

/**
 * Rounds a hand-picked size to the H3 multiple, keeping the smallest usable
 * canvas. Missing or zero values fall back to one multiple.
 */
export const snapH3Size = (v: number | undefined): number => {
    const n =
        Math.round((v ?? H3_SIZE_MULTIPLE) / H3_SIZE_MULTIPLE) *
        H3_SIZE_MULTIPLE;
    return Math.max(H3_SIZE_MULTIPLE, n);
};

/**
 * Give the H3 video run a canvas the user picked instead of the one the
 * aspect list + megapixel slider describe.
 *
 * The `ResolutionSelector` node that normally drives the conditioning's
 * width/height (and, on I2V, the frame scale nodes) keeps its own controls,
 * but with the toggle on every input of the run that points at its outputs is
 * replaced with the picked size literals, and the node itself is dropped —
 * nothing may size the canvas from the aspect/megapixels pair anymore. The
 * sizes are snapped to the H3 multiple of 32 first, so a step the user picked
 * below it cannot produce a canvas the model rejects.
 *
 * Config control fields: `resolution_node_id` — the node whose outputs get
 * replaced.
 */
export const applyMiniMaxH3CustomResolution = (
    api: Workflow,
    value: MiniMaxH3CustomResolutionValue | undefined,
    control: controlType,
    width: number | undefined,
    height: number | undefined,
): void => {
    const resId = control.resolution_node_id;
    if (!value?.enabled || !resId || !api[resId]) {
        return;
    }
    const size = {
        width: snapH3Size(width),
        height: snapH3Size(height),
    };
    for (const node of Object.values(api)) {
        for (const key of Object.keys(node.inputs)) {
            const input = node.inputs[key];
            if (isNodeRef(input) && input[0] === resId) {
                node.inputs[key] = input[1] === 1 ? size.height : size.width;
            }
        }
    }
    delete api[resId];
};