import { Workflow } from '../../api/graph';
import { clearNodeSlots, insertGraph } from '../../api/utils';
import { controlType } from '../../redux/config';
import { activeEntries } from '../../utils/arraySlots';

/**
 * One row of the Ideogram 4.6 image array.
 */
export type IdeogramImageEntry = {
    image?: string;
    skip?: boolean;
};

/**
 * A row that actually carries a file, i.e. one that reaches the graph.
 */
type IdeogramActiveImage = { image: string; skip?: boolean };

/**
 * Wire the image array of the Ideogram 4.6 edit workflow. The first active
 * entry is the image being edited and stays on the `LoadImage` the workflow
 * already holds, which the size of the run and the snapback reference both read;
 * every later entry is a reference, loaded once and offered to both consumers:
 *
 * - `ReferenceMultiLatent` numbers its slots from 0 (`images.image0`);
 * - `Ideogram46MagicPrompt` numbers the same pictures from 1 (`images.image1`).
 *
 * That offset is the whole shape of this handler: one row lands in slot N of one
 * node and slot N+1 of the other, and both orderings are the position the edit
 * request talks about ("put the jacket from image 1 on the model from image 2").
 * Skipping a row therefore has to drop it from the array rather than leave a
 * hole, or every later picture would be named wrong.
 *
 * Config control fields: `image_node_id` (the edited image's `LoadImage`),
 * `cond_node_id` (`ReferenceMultiLatent`), `magic_node_id`
 * (`Ideogram46MagicPrompt`).
 */
export const applyIdeogramImages = (
    api: Workflow,
    entries: IdeogramImageEntry[] | undefined,
    control: controlType,
): void => {
    const imageId = control.image_node_id;
    const condId = control.cond_node_id;
    const magicId = control.magic_node_id;
    if (
        !imageId ||
        !condId ||
        !magicId ||
        !api[imageId] ||
        !api[condId] ||
        !api[magicId]
    ) {
        return;
    }
    const images: IdeogramActiveImage[] = activeEntries(entries).filter(
        (e): e is IdeogramActiveImage => !!e.image,
    );
    const [primary, ...refs] = images;
    if (primary) {
        api[imageId].inputs.image = primary.image;
    }
    // The slot that already carries the edited image is the first of each node's
    // own numbering, so the reference slots after it are what a shorter list
    // leaves behind.
    clearNodeSlots(api, condId, /^images\.image(\d+)$/, 0);
    clearNodeSlots(api, magicId, /^images\.image(\d+)$/, 1);
    refs.forEach((entry, idx) => {
        const base = insertGraph(api, {
            ':load': {
                inputs: { image: entry.image },
                class_type: 'LoadImage',
                _meta: { title: `image_${idx + 2} (reference)` },
            },
        });
        api[condId].inputs[`images.image${idx + 1}`] = [`${base}:load`, 0];
        api[magicId].inputs[`images.image${idx + 2}`] = [`${base}:load`, 0];
    });
};
