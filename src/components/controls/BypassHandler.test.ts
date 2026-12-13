import { describe, expect, it } from 'vitest';
import { Workflow } from '../../api/graph';
import { controlType } from '../../redux/config';
import { applyBypass } from './BypassHandler';

const control: controlType = {
    id: 'handle',
    field: 'value',
    bypass_node_id: '61',
    consumer_node_id: '18',
    consumer_field: 'images',
    source_node_id: '14',
};

const makeApi = (): Workflow => ({
    '14': { inputs: { samples: ['13', 0] }, class_type: 'VAEDecode' },
    '18': { inputs: { images: ['61', 0] }, class_type: 'SaveImage' },
    '61': {
        inputs: { image: ['14', 0], reference: ['55', 0] },
        class_type: 'Ideogram46Snapback',
    },
});

describe('applyBypass', () => {
    it('leaves the workflow wiring in place when the node stays', () => {
        const api = makeApi();
        applyBypass(api, true, control);
        expect(api['18'].inputs.images).toEqual(['61', 0]);
        expect(api['61']).toBeDefined();
    });

    it('plugs the consumer into the input the bypassed node sat on', () => {
        const api = makeApi();
        applyBypass(api, false, control);
        expect(api['18'].inputs.images).toEqual(['14', 0]);
    });

    it('drops the bypassed node so it cannot run', () => {
        const api = makeApi();
        applyBypass(api, false, control);
        expect(api['61']).toBeUndefined();
    });

    it('reads another output of the source node when asked to', () => {
        const api = makeApi();
        applyBypass(api, false, { ...control, source_output: 2 });
        expect(api['18'].inputs.images).toEqual(['14', 2]);
    });

    it('does nothing without the ids it needs', () => {
        const api = makeApi();
        applyBypass(api, false, { id: 'handle', field: 'value' });
        applyBypass(api, true, { id: 'handle', field: 'value' });
        expect(api['18'].inputs.images).toEqual(['61', 0]);
        expect(api['61']).toBeDefined();
    });

    it('leaves the graph alone when the bypassed node is already gone', () => {
        const api = makeApi();
        delete api['61'];
        api['18'].inputs.images = ['14', 0];
        applyBypass(api, true, control);
        expect(api['18'].inputs.images).toEqual(['14', 0]);
    });
});
