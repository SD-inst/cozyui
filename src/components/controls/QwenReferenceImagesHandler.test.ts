import { describe, expect, it } from 'vitest';
import { Workflow } from '../../api/graph';
import { controlType } from '../../redux/config';
import {
    QwenReferenceEntry,
    applyQwenReferenceImages,
} from './QwenReferenceImagesHandler';

const control = {
    id: 'handle',
    field: '',
    positive_node_id: '6',
    negative_node_id: '7',
    vae_encode_node_id: '58',
} as controlType;

/**
 * The workflow's own placeholder: `pixels` names a node the file never
 * defines, because the picture is meant to arrive from the handler.
 */
const api = (): Workflow => ({
    '3': { inputs: { latent_image: ['58', 0] }, class_type: 'KSampler' },
    '6': { inputs: { prompt: 'p' }, class_type: 'QwenImageConditioning' },
    '7': { inputs: { prompt: 'n' }, class_type: 'QwenImageConditioning' },
    '39': { inputs: { vae_name: 'v' }, class_type: 'VAELoader' },
    '58': {
        inputs: { pixels: ['75', 0], vae: ['39', 0] },
        class_type: 'VAEEncode',
    },
});

const rows = (...entries: QwenReferenceEntry[]): QwenReferenceEntry[] =>
    entries;

const entry = (image: string): QwenReferenceEntry => ({ image, size: 1 });

const scaleNodes = (api: Workflow) =>
    Object.values(api).filter(
        (n) => n.class_type === 'ImageScaleToTotalPixels',
    ).length;

describe('applyQwenReferenceImages', () => {
    it('numbers the conditionings by row and feeds the encoder the first row', () => {
        const api_ = api();
        applyQwenReferenceImages(
            api_,
            rows(entry('a.png'), entry('b.png')),
            control,
        );
        expect(api_['6'].inputs.image1).toEqual(api_['7'].inputs.image1);
        expect(api_['6'].inputs.image2).toEqual(api_['7'].inputs.image2);
        expect(api_['6'].inputs.image1).not.toEqual(api_['6'].inputs.image2);
        expect(api_['58'].inputs.pixels).toEqual(api_['6'].inputs.image1);
        expect(scaleNodes(api_)).toBe(2);
    });

    it('feeds the encoder the first active row when the first row is empty', () => {
        // The placeholder is a reference to a node that exists nowhere, so
        // leaving it in place is a run ComfyUI refuses to validate.
        const api_ = api();
        applyQwenReferenceImages(
            api_,
            rows({ image: '', size: 1 }, entry('b.png')),
            control,
        );
        expect(api_['6'].inputs.image1).toBeUndefined();
        expect(api_['58'].inputs.pixels).toEqual(api_['6'].inputs.image2);
    });

    it('skips a row marked skip, for the encoder as well', () => {
        const api_ = api();
        applyQwenReferenceImages(
            api_,
            rows({ ...entry('a.png'), skip: true }, entry('b.png')),
            control,
        );
        expect(api_['6'].inputs.image1).toBeUndefined();
        expect(api_['58'].inputs.pixels).toEqual(api_['6'].inputs.image2);
    });

    it('leaves the graph alone when no row holds a picture', () => {
        const api_ = api();
        const before = JSON.stringify(api_);
        applyQwenReferenceImages(
            api_,
            rows({ image: '', size: 1 }, { ...entry('a.png'), skip: true }),
            control,
        );
        expect(JSON.stringify(api_)).toBe(before);
    });
});
