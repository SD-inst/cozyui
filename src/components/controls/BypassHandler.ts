import { Workflow } from '../../api/graph';
import { controlType } from '../../redux/config';

/**
 * Take a node out of the chain when a toggle is off, plugging whatever fed it
 * straight into what consumed it. The graph is reloaded fresh from the API JSON
 * on every generation, so switching back on needs nothing but leaving the
 * workflow's own wiring in place — and the bypassed node is dropped from the
 * run rather than left hanging with no consumer.
 *
 * Config control fields: `bypass_node_id` (the node taken out),
 * `consumer_node_id` + `consumer_field` (where its output is plugged),
 * `source_node_id` + `source_output` (the input the bypassed node sits on top
 * of, `source_output` defaulting to 0).
 */
export const applyBypass = (
    api: Workflow,
    enabled: boolean,
    control: controlType,
): void => {
    const { bypass_node_id, consumer_node_id, consumer_field, source_node_id } =
        control;
    if (
        !bypass_node_id ||
        !consumer_node_id ||
        !consumer_field ||
        !source_node_id ||
        !api[consumer_node_id]
    ) {
        return;
    }
    if (enabled) {
        if (!api[bypass_node_id]) {
            return;
        }
        api[consumer_node_id].inputs[consumer_field] = [bypass_node_id, 0];
        return;
    }
    if (!api[source_node_id]) {
        return;
    }
    api[consumer_node_id].inputs[consumer_field] = [
        source_node_id,
        control.source_output ?? 0,
    ];
    delete api[bypass_node_id];
};
