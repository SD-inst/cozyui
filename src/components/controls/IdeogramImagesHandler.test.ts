import { describe, expect, it } from 'vitest';
import { NodeRef, Workflow } from '../../api/graph';
import { controlType } from '../../redux/config';
import { applyIdeogramImages } from './IdeogramImagesHandler';

const control: controlType = {
    id: 'handle',
    field: 'image',
    image_node_id: '55',
    cond_node_id: '59',
    magic_node_id: '7',
};

const makeApi = (): Workflow => ({
    '7': {
        inputs: { prompt: ['5', 0], seed: 1024, 'images.image1': ['55', 0] },
        class_type: 'Ideogram46MagicPrompt',
    },
    '55': { inputs: { image: 'old.png' }, class_type: 'LoadImage' },
    '59': {
        inputs: {
            positive: ['9', 0],
            resolution: 'keep resolution',
            'images.image0': ['55', 0],
        },
        class_type: 'ReferenceMultiLatent',
    },
});

const loadedBy = (api: Workflow, nodeId: string, field: string) => {
    const ref = api[nodeId].inputs[field] as NodeRef;
    return api[ref[0]];
};

describe('applyIdeogramImages', () => {
    it('edits the first image and wires the rest into both consumers', () => {
        const api = makeApi();
        applyIdeogramImages(
            api,
            [{ image: 'a.png' }, { image: 'b.png' }, { image: 'c.png' }],
            control,
        );

        expect(api['55'].inputs.image).toBe('a.png');
        // the edited image stays on the workflow's own LoadImage
        expect(api['59'].inputs['images.image0']).toEqual(['55', 0]);
        expect(api['7'].inputs['images.image1']).toEqual(['55', 0]);
        expect(loadedBy(api, '59', 'images.image1').inputs.image).toBe('b.png');
        expect(loadedBy(api, '59', 'images.image2').inputs.image).toBe('c.png');
        expect(loadedBy(api, '7', 'images.image2').inputs.image).toBe('b.png');
        expect(loadedBy(api, '7', 'images.image3').inputs.image).toBe('c.png');
    });

    it('numbers one picture the same slot in both nodes, offset by their base', () => {
        const api = makeApi();
        applyIdeogramImages(
            api,
            [{ image: 'a.png' }, { image: 'b.png' }],
            control,
        );
        const cond = api['59'].inputs['images.image1'] as NodeRef;
        const magic = api['7'].inputs['images.image2'] as NodeRef;
        expect(cond).toEqual(magic);
    });

    it('renumbers contiguously when a row is skipped or empty', () => {
        const api = makeApi();
        applyIdeogramImages(
            api,
            [
                { image: 'a.png' },
                { image: 'gone.png', skip: true },
                { image: '' },
                { image: 'd.png' },
            ],
            control,
        );
        expect(loadedBy(api, '59', 'images.image1').inputs.image).toBe('d.png');
        expect(loadedBy(api, '7', 'images.image2').inputs.image).toBe('d.png');
        expect(api['59'].inputs['images.image2']).toBeUndefined();
        expect(api['7'].inputs['images.image3']).toBeUndefined();
    });

    it('drops the slots of a previous run that had more images', () => {
        const api = makeApi();
        api['59'].inputs['images.image1'] = ['5', 0];
        api['59'].inputs['images.image2'] = ['6', 0];
        api['7'].inputs['images.image2'] = ['7', 0];
        api['7'].inputs['images.image3'] = ['8', 0];

        applyIdeogramImages(api, [{ image: 'a.png' }, { image: 'b.png' }], control);

        expect(api['59'].inputs['images.image0']).toEqual(['55', 0]);
        expect(api['7'].inputs['images.image1']).toEqual(['55', 0]);
        expect(loadedBy(api, '59', 'images.image1').inputs.image).toBe('b.png');
        expect(loadedBy(api, '7', 'images.image2').inputs.image).toBe('b.png');
        expect(api['59'].inputs['images.image2']).toBeUndefined();
        expect(api['7'].inputs['images.image3']).toBeUndefined();
    });

    it('runs on the edited image alone', () => {
        const api = makeApi();
        applyIdeogramImages(api, [{ image: 'a.png' }], control);
        expect(api['55'].inputs.image).toBe('a.png');
        expect(api['59'].inputs['images.image0']).toEqual(['55', 0]);
        expect(api['7'].inputs['images.image1']).toEqual(['55', 0]);
        expect(api['59'].inputs['images.image1']).toBeUndefined();
        expect(api['7'].inputs['images.image2']).toBeUndefined();
    });

    it('leaves the edited image node alone with no image at all', () => {
        const api = makeApi();
        api['59'].inputs['images.image1'] = ['5', 0];
        api['7'].inputs['images.image2'] = ['7', 0];

        applyIdeogramImages(api, [], control);

        // the reference slots still go, so a stale picture cannot survive an
        // empty list
        expect(api['59'].inputs['images.image1']).toBeUndefined();
        expect(api['7'].inputs['images.image2']).toBeUndefined();
        // and the edited image is not blanked: the tab locks Generate here
        expect(api['55'].inputs.image).toBe('old.png');
    });
});
