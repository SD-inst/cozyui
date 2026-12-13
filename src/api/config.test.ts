import { readFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';
import { NodeRef, Workflow, isNodeRef } from './graph';
import { controlType } from '../redux/config';
import { applyBypass } from '../components/controls/BypassHandler';
import { applyMiniMaxH3CustomResolution } from '../components/controls/MiniMaxH3CustomResolutionHandler';
import { applyPromptUpsample } from '../components/controls/PromptUpsampleHandler';
import { getCreateVideoNodeId } from './utils';

// The app config and its API workflows live in public/ (outside src/), so read
// them from disk rather than through the bundler.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel: string): any =>
    JSON.parse(readFileSync(resolve(ROOT, rel), 'utf8'));

const config = read('public/conf/config.json') as {
    tabs: Record<
        string,
        {
            api?: string;
            result?: ResultEntry | ResultEntry[];
            controls?: Record<string, Record<string, string>>;
        }
    >;
};

type ResultEntry = { id?: string; type?: string };

/** Collects every gifs result entry across all tabs, with its workflow. */
const collectGifs = (): { tab: string; api: Workflow; id: string }[] => {
    const out: { tab: string; api: Workflow; id: string }[] = [];
    for (const [tab, tabCfg] of Object.entries(config.tabs)) {
        const results = tabCfg.result;
        if (!results || !tabCfg.api) {
            continue;
        }
        const list = Array.isArray(results) ? results : [results];
        for (const r of list) {
            if (r.type !== 'gifs' || !r.id) {
                continue;
            }
            const api = read(`public/${tabCfg.api}`) as Workflow;
            out.push({ tab, api, id: r.id });
        }
    }
    return out;
};

describe('config.json — gifs result wiring', () => {
    const gifs = collectGifs();

    it('has at least one gifs result to check', () => {
        expect(gifs.length).toBeGreaterThan(0);
    });

    it('every gifs result.id points to a SaveVideo that feeds a CreateVideo', () => {
        const problems: string[] = [];
        for (const { tab, api, id } of gifs) {
            const node = api[id];
            if (!node) {
                problems.push(`${tab}: result.id='${id}' does not exist in the API`);
                continue;
            }
            if (node.class_type !== 'SaveVideo') {
                problems.push(
                    `${tab}: result.id='${id}' is '${node.class_type}', expected SaveVideo`,
                );
                continue;
            }
            const video = node.inputs.video;
            if (!isNodeRef(video)) {
                problems.push(`${tab}: SaveVideo '${id}' has no 'video' node reference`);
                continue;
            }
            const target = api[video[0]];
            if (!target || target.class_type !== 'CreateVideo') {
                problems.push(
                    `${tab}: SaveVideo '${id}' video ref -> '${video[0]}' is not a CreateVideo`,
                );
            }
        }
        expect(problems).toEqual([]);
    });

    it('getCreateVideoNodeId resolves a CreateVideo for every gifs tab', () => {
        const problems: string[] = [];
        for (const { tab, api, id } of gifs) {
            const cvId = getCreateVideoNodeId(api, id);
            const cvNode = api[cvId];
            if (!cvNode || cvNode.class_type !== 'CreateVideo') {
                problems.push(
                    `${tab}: getCreateVideoNodeId('${id}') -> '${cvId}' is not a CreateVideo`,
                );
            }
        }
        expect(problems).toEqual([]);
    });
});

/**
 * Every tab that offers ref mods names the conditioning node to inject into and
 * the node that consumes it, in its own control entry. The apply node is only
 * wired in when the consumer really reads that conditioning node, so a stale id
 * silently drops every mod from the run.
 */
describe('config.json — refmods wiring', () => {
    const refModTabs = Object.entries(config.tabs).flatMap(
        ([tab, tabCfg]) => {
            const control = tabCfg.controls?.refmods;
            if (!tabCfg.api || !control) {
                return [];
            }
            return [
                {
                    tab,
                    api: read(`public/${tabCfg.api}`) as Workflow,
                    control,
                },
            ];
        },
    );

    it('has tabs with refmods to check', () => {
        expect(refModTabs.length).toBeGreaterThan(0);
    });

    it('the named conditioning node feeds the named consumer', () => {
        const problems: string[] = [];
        for (const { tab, api, control } of refModTabs) {
            const { cond_node_id: cond, cond_consumer_node_id: consumer } =
                control;
            if (!cond || !consumer) {
                problems.push(`${tab}: refmods needs cond_node_id and cond_consumer_node_id`);
                continue;
            }
            if (!api[cond]) {
                problems.push(`${tab}: refmods cond_node_id='${cond}' is not in the API`);
            }
            const node = api[consumer];
            if (!node) {
                problems.push(`${tab}: refmods cond_consumer_node_id='${consumer}' is not in the API`);
                continue;
            }
            if (!isNodeRef(node.inputs.conditioning) || node.inputs.conditioning[0] !== cond) {
                problems.push(
                    `${tab}: refmods consumer '${consumer}' does not read conditioning from '${cond}'`,
                );
            }
        }
        expect(problems).toEqual([]);
    });
});

/**
 * A control naming a node directly (anything but `handle` / `skip`) and a
 * result entry are applied straight to the workflow when generating, so an id
 * that no longer exists in the API JSON silently drops that control or leaves
 * the result panel empty forever. Checked for every tab, including the ones
 * whose only result is a text preview.
 */
describe('config.json — control and result ids resolve in the API', () => {
    const problems: string[] = [];
    for (const [tab, tabCfg] of Object.entries(config.tabs)) {
        if (!tabCfg.api) {
            continue;
        }
        const api = read(`public/${tabCfg.api}`) as Workflow;
        for (const [name, control] of Object.entries(tabCfg.controls ?? {})) {
            if (control.id === 'handle' || control.id === 'skip') {
                continue;
            }
            const ids = Array.isArray(control.id)
                ? (control.id as unknown as string[])
                : [control.id];
            for (const id of ids) {
                if (!id) {
                    continue;
                }
                if (!api[id]) {
                    problems.push(`${tab}.${name}: id='${id}' is not in the API`);
                } else if (
                    control.field &&
                    api[id].inputs[control.field] === undefined
                ) {
                    problems.push(
                        `${tab}.${name}: node '${id}' has no input '${control.field}'`,
                    );
                }
            }
        }
        const results = tabCfg.result;
        const entries = Array.isArray(results)
            ? results
            : results
              ? [results]
              : [];
        for (const r of entries) {
            if (r.id && !api[r.id]) {
                problems.push(`${tab}: result.id='${r.id}' is not in the API`);
            }
        }
    }

    it('every direct control id and field, and every result id, exists', () => {
        expect(problems).toEqual([]);
    });
});

/**
 * A control that takes a node out of the run must leave nothing pointing at
 * it — a workflow that routes another node's input *through* one of those
 * (a preview wedged between a switch and the node that consumes the switch's
 * output) turns the control into a validation error about the deleted id, and
 * a source node whose consumers were not rewired does the same. Checked by
 * running each such control's own handler over its own workflow: ComfyUI
 * validates every node it is sent, so one reference to a removed id is enough
 * to refuse the whole run.
 */
describe('config.json — a control that drops a node leaves a sendable graph', () => {
    /** Every input still pointing at `gone`, which the control just removed. */
    const leftPointingAt = (api: Workflow, gone: string): string[] =>
        Object.entries(api)
            .flatMap(([id, node]) =>
                Object.entries(node.inputs)
                    .filter(([, v]) => isNodeRef(v) && (v as NodeRef)[0] === gone)
                    .map(([field]) => `${id}.${field}`),
            )
            .sort();

    type Case = {
        label: string;
        run: () => { api: Workflow; removed?: string };
    };

    const cases: Case[] = Object.entries(config.tabs).flatMap(
        ([tab, tabCfg]): Case[] =>
            Object.entries(tabCfg.controls ?? {}).flatMap(
                ([name, control]): Case[] => {
                    const load = () => read(`public/${tabCfg.api}`) as Workflow;
                    const c = control as unknown as controlType;
                    if (control.preview_node_id) {
                        return [
                            {
                                label: `${tab}.${name} drops its text preview`,
                                run: () => {
                                    const api = load();
                                    applyPromptUpsample(api, false, c, '');
                                    return {
                                        api,
                                        removed: control.preview_node_id,
                                    };
                                },
                            },
                        ];
                    }
                    if (control.bypass_node_id) {
                        return [
                            {
                                label: `${tab}.${name} routes around the node it bypasses`,
                                run: () => {
                                    const api = load();
                                    applyBypass(api, false, c);
                                    return {
                                        api,
                                        removed: control.bypass_node_id,
                                    };
                                },
                            },
                        ];
                    }
                    if (control.resolution_node_id) {
                        return [
                            {
                                label: `${tab}.${name} sizes the run without its resolution node`,
                                run: () => {
                                    const api = load();
                                    applyMiniMaxH3CustomResolution(
                                        api,
                                        { enabled: true, width: 1024, height: 1024 },
                                        c,
                                        1024,
                                        1024,
                                    );
                                    return {
                                        api,
                                        removed: control.resolution_node_id,
                                    };
                                },
                            },
                        ];
                    }
                    return [];
                },
            ),
    );

    it.each(cases)('$label', ({ run }) => {
        const { api, removed } = run();
        if (!removed) {
            return;
        }
        expect(api[removed]).toBeUndefined();
        expect(leftPointingAt(api, removed)).toEqual([]);
    });

    it('found the controls it means to cover', () => {
        expect(cases.length).toBeGreaterThanOrEqual(5);
    });
});
