import { describe, expect, it } from 'vitest';
import { Workflow, isNodeRef } from '../../api/graph';
import { controlType } from '../../redux/config';
import {
    H3_SIZE_MULTIPLE,
    applyMiniMaxH3CustomResolution,
    snapH3Size,
} from './MiniMaxH3CustomResolutionHandler';

const control: controlType = {
    id: 'handle',
    field: 'value',
    resolution_node_id: '115',
    order: 300,
};

/** Mirrors the I2V run: the selector drives the conditioning and both frame scales. */
const makeApi = (): Workflow => ({
    '115': {
        inputs: {
            aspect_ratio: '16:9 (Widescreen)',
            megapixels: 0.4,
            multiple: 32,
        },
        class_type: 'ResolutionSelector',
    },
    '105:104': {
        inputs: { width: ['115', 0], height: ['115', 1] },
        class_type: 'MiniMaxH3ImageToVideo',
    },
    '138': {
        inputs: { width: ['115', 0], height: ['115', 1] },
        class_type: 'ImageScale',
    },
    '139': {
        inputs: { width: ['115', 0], height: ['115', 1] },
        class_type: 'ImageScale',
    },
});

describe('snapH3Size', () => {
    it('rounds to the H3 multiple of 32', () => {
        expect(snapH3Size(962)).toBe(960);
        expect(snapH3Size(976)).toBe(992);
        expect(snapH3Size(864)).toBe(864);
    });

    it('keeps the smallest usable canvas', () => {
        expect(snapH3Size(0)).toBe(H3_SIZE_MULTIPLE);
        expect(snapH3Size(10)).toBe(H3_SIZE_MULTIPLE);
        expect(snapH3Size(undefined)).toBe(H3_SIZE_MULTIPLE);
    });
});

describe('applyMiniMaxH3CustomResolution', () => {
    it('leaves the selector and its consumers alone while the toggle is off', () => {
        const api = makeApi();
        applyMiniMaxH3CustomResolution(api, { enabled: false }, control, 864, 480);

        expect(api['115']).toBeDefined();
        expect(api['105:104'].inputs.width).toEqual(['115', 0]);
        expect(api['138'].inputs.height).toEqual(['115', 1]);
    });

    it('replaces every selector output with the picked size and drops the node', () => {
        const api = makeApi();
        // 1024x576 is exactly 16:9 and already a multiple of 32.
        applyMiniMaxH3CustomResolution(
            api,
            { enabled: true },
            control,
            1024,
            576,
        );

        expect(api['105:104'].inputs.width).toBe(1024);
        expect(api['105:104'].inputs.height).toBe(576);
        expect(api['138'].inputs.width).toBe(1024);
        expect(api['139'].inputs.height).toBe(576);
        expect(api['115']).toBeUndefined();
    });

    it('snaps the picked size to the multiple of 32', () => {
        const api = makeApi();
        applyMiniMaxH3CustomResolution(
            api,
            { enabled: true },
            control,
            1002,
            600,
        );

        // 1002 -> 992, 600 -> 608
        expect(api['105:104'].inputs.width).toBe(992);
        expect(api['105:104'].inputs.height).toBe(608);
    });

    it('is a no-op when the control names no resolution node', () => {
        const api = makeApi();
        applyMiniMaxH3CustomResolution(
            api,
            { enabled: true },
            { ...control, resolution_node_id: undefined },
            1280,
            720,
        );

        expect(api['115']).toBeDefined();
        expect(api['105:104'].inputs.width).toEqual(['115', 0]);
    });

    it('never leaves an input pointing at the deleted node', () => {
        const api = makeApi();
        applyMiniMaxH3CustomResolution(
            api,
            { enabled: true },
            control,
            1280,
            720,
        );

        const dead = Object.entries(api).flatMap(([id, node]) =>
            Object.entries(node.inputs)
                .filter(([, v]) => isNodeRef(v) && !api[v[0]])
                .map(([field]) => `${id}.${field}`),
        );
        expect(dead).toEqual([]);
    });
});