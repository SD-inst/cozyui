import {
    Workflow,
    WorkflowNode,
    InputValue,
    NodeId,
    isNodeRef,
} from './graph';

/**
 * Cache-busting tokens for `/api/view`.
 *
 * ComfyUI can write new bytes under a name the browser has already cached, so
 * every view URL carries a `noCache` token. It used to be one global value
 * refreshed whenever any node executed, which made every result on screen
 * change its URL when an unrelated one arrived: the audio element reloaded and
 * stopped playing, the image re-fetched, thumbnails flickered. The token is now
 * per file, so a URL only changes when the file behind it was actually
 * rewritten — `invalidateOutputUrls` forgets the tokens of the files a node has
 * just written.
 */
const cacheTokens: Record<string, string> = {};

const cacheKey = (type?: string, subfolder?: string, filename?: string) =>
    `${type ?? ''}/${subfolder ?? ''}/${filename ?? ''}`;

/** The current cache-busting token for one served file, minted on first use. */
export const viewCacheToken = (
    filename: string,
    subfolder?: string,
    type?: string,
) =>
    (cacheTokens[cacheKey(type, subfolder, filename)] ||= Math.floor(
        Math.random() * 1000000,
    ).toFixed(0));

/**
 * Forget the tokens of the files a node just wrote, so the next URL built for
 * them asks the browser for the new bytes. Everything else keeps its URL — and
 * with it its playback, its decoded frame and its place on screen.
 */
export const invalidateOutputUrls = (output: any) => {
    for (const entries of Object.values(output ?? {})) {
        if (!Array.isArray(entries)) {
            continue;
        }
        for (const r of entries) {
            if (r?.filename) {
                delete cacheTokens[cacheKey(r.type, r.subfolder, r.filename)];
            }
        }
    }
};

export const getFreeNodeId = (api: Workflow) =>
    Object.keys(api)
        .map((k) => parseInt(k.split(':')[0]))
        .reduce((a, k) => Math.max(a, k), 0) + 1;

/**
 * Returns the id of the node that feeds a `SaveVideo` node — i.e. the
 * `CreateVideo` node it references via its `video` input. Follows the actual
 * link in the workflow rather than relying on a hardcoded id. Falls back to
 * the `SaveVideo` node id itself if no `video` reference is found.
 */
export const getCreateVideoNodeId = (
    api: Workflow,
    saveVideoNodeId: NodeId,
): NodeId => {
    const video = api[saveVideoNodeId]?.inputs?.video;
    return isNodeRef(video) ? video[0] : saveVideoNodeId;
};

/**
 * Inserts a node between input_node and output_node(s),
 * the graph will look like this: input_node => node => output_node
 *
 * @param api ComfyUI API object
 * @param output_node_ids id or array of ids of the output node(s)
 * @param field field name in our node where the input node (before our node) will connect, also the output node field unless overridden (see below)
 * @param node our node object being inserted
 * @param node_output_index our node's output index, 0 by default
 * @param node_field_override our node's input field override
 * if it's different (rarely needed)
 * @returns our node id
 */
export const insertNode = (
    api: Workflow,
    output_node_ids: string | string[],
    field: string,
    node: WorkflowNode,
    node_output_index: number = 0,
    node_field_override?: string
): string => {
    const new_node_id = getFreeNodeId(api) + '';
    api[new_node_id] = node;

    const ids =
        output_node_ids instanceof Array ? output_node_ids : [output_node_ids];
    ids.forEach((id) => {
        const input_node = api[id].inputs[field];
        node.inputs[node_field_override || field] = input_node;
        api[id].inputs[field] = [new_node_id, node_output_index];
    });
    return new_node_id;
};

export const replaceNodeConnection = (
    api: Workflow,
    target_node_id: string,
    target_field: string,
    node: WorkflowNode,
    output_index: number = 0
): string => {
    const new_node_id = getFreeNodeId(api) + '';
    api[new_node_id] = node;
    api[target_node_id].inputs[target_field] = [new_node_id, output_index];
    return new_node_id;
};

/**
 * Drop the numbered autogrow slots a previous run left behind on a node,
 * keeping the ones numbered up to `keep`. An autogrow input writes one input
 * per slot (`images.image0`, `images.image_1`, …) and every node names its own
 * slots, so the caller supplies the pattern that matches them — and the graph
 * is reloaded fresh per generation, which makes this the only place a stale
 * slot from a run with more images can be cleared.
 */
export const clearNodeSlots = (
    api: Workflow,
    id: string,
    pattern: RegExp,
    keep: number,
): void => {
    const node = api[id];
    if (!node) {
        return;
    }
    for (const key of Object.keys(node.inputs)) {
        const slot = key.match(pattern)?.[1];
        if (slot !== undefined && parseInt(slot) > keep) {
            delete node.inputs[key];
        }
    }
};

export const makeOutputUrl = (apiUrl: string, r: any) => {
    if (r.url) {
        return r.url;
    }
    return `${apiUrl}/api/view?filename=${r.filename}&subfolder=${r.subfolder}&type=${r.type}&noCache=${viewCacheToken(
        r.filename,
        r.subfolder,
        r.type,
    )}`;
};

export const bigRandom = (len: number) => {
    const hexString = Array(len)
        .fill(0)
        .map(() => Math.round(Math.random() * 0xf).toString(16))
        .join('');

    return BigInt(`0x${hexString}`).toString();
};

/**
 *
 * @param api ComfyUI API object
 * @param graph object with nodes to insert, IDs should start with a colon ':', a free node ID will be prepended; all links between the graph nodes will also be prepended with this free node ID, if they start with a colon, otherwise they're unchanged
 * @returns new node ID which is prefixed to all nodes in the graph and
 */
export const insertGraph = (api: Workflow, graph: Workflow) => {
    const newNodeID = getFreeNodeId(api) + '';
    Object.entries(graph).forEach(([k, v]) => {
        const inputs = Object.fromEntries(
            Object.entries(v.inputs).map(
                ([ik, iv]): [string, InputValue] => {
                    if (isNodeRef(iv) && iv[0].startsWith(':')) {
                        return [ik, [newNodeID + iv[0], iv[1]]];
                    }
                    return [ik, iv];
                }
            )
        );
        api[`${newNodeID}${k}`] = { ...v, inputs };
    });
    return newNodeID;
};
