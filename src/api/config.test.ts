import { readFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';
import { NodeRef, Workflow, isNodeRef } from './graph';
import { controlType } from '../redux/config';
import { applyBypass } from '../components/controls/BypassHandler';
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
 * A toggle that takes a node out of the run deletes it from the graph, so the
 * workflow must not route anything *through* that node on its way somewhere
 * else — a pass-through in the data path turns the toggle off into a
 * validation error about the deleted id. Checked by running the tab's own
 * handlers with each block off and looking for references that no longer
 * resolve.
 */
describe('config.json — switching an optional block off leaves a sendable graph', () => {
    const tab = 'Ideogram 4.6 Edit';
    const tabCfg = config.tabs[tab];
    const controls = tabCfg.controls ?? {};

    const readApi = (): Workflow =>
        read(`public/${tabCfg.api}`) as Workflow;

    const control = (name: string): controlType =>
        controls[name] as unknown as controlType;

    const dangling = (api: Workflow): string[] =>
        Object.entries(api).flatMap(([id, node]) =>
            Object.entries(node.inputs)
                .filter(([, v]) => isNodeRef(v) && !api[(v as NodeRef)[0]])
                .map(([field, v]) => `${id}.${field} -> ${(v as NodeRef)[0]}`),
        );

    it('drops the text preview the caption panel reads', () => {
        const api = readApi();
        applyPromptUpsample(api, false, control('magic_prompt'), '');
        expect(api['52']).toBeUndefined();
        expect(dangling(api)).toEqual([]);
    });

    it('bypasses the snapback node the save node reads', () => {
        const api = readApi();
        applyBypass(api, false, control('snapback'));
        expect(api['61']).toBeUndefined();
        expect(dangling(api)).toEqual([]);
    });
});
