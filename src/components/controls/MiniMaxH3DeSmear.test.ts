import { describe, expect, it } from 'vitest';
import { getFreeNodeId } from '../../api/utils';
import { controlType } from '../../redux/config';
import { applyDeSmear, TValue } from './MiniMaxH3DeSmearHandler';

const value: TValue = {
    enabled: true,
    motion_mode: 'auto_adaptive_4x (1x/2x/3x/4x)',
    four_x_method: 'auto',
    latent_sharpen: 0.1,
    scheduler: 'distilled_2step',
    total_steps: 12,
    inject: 0.42,
    post_sharpen: 0.05,
};

const control: controlType = {
    id: 'handle',
    field: '',
    order: 160,
    guider_node_id: '105:16',
    sampler_node_id: '105:14',
    video_vae_decode_node_id: '105:10',
    vae_node_id: '105:11',
};

const makeApi = (): Record<string, any> => ({
    '105:11': { inputs: { vae_name: 'vae.safetensors' }, class_type: 'VAELoader' },
    '137': { inputs: { model: ['136', 0] }, class_type: 'SpectrumApplyMiniMaxH3' },
    '105:16': {
        inputs: { model: ['137', 0], conditioning: ['105:104', 0] },
        class_type: 'BasicGuider',
    },
    '105:15': { inputs: { noise_seed: ['123', 0] }, class_type: 'RandomNoise' },
    '105:14': {
        inputs: {
            noise: ['105:15', 0],
            guider: ['105:16', 0],
            latent_image: ['105:104', 1],
        },
        class_type: 'SamplerCustomAdvanced',
    },
    '105:10': { inputs: { samples: ['105:14', 0] }, class_type: 'VAEDecode' },
    '105:23': {
        inputs: { samples: ['105:14', 0] },
        class_type: 'VAEDecodeAudio',
    },
    '105:121': {
        inputs: { images: ['105:10', 0], audio: ['105:23', 0] },
        class_type: 'CreateVideo',
    },
    '138': { inputs: { video: ['105:121', 0] }, class_type: 'SaveVideo' },
});

const findByClass = (api: Record<string, any>, classType: string) =>
    Object.entries(api).filter(([, n]) => n.class_type === classType);

const byId = (api: Record<string, any>, base: string, key: string) =>
    api[base + ':' + key];

describe('applyDeSmear', () => {
    it('does nothing when disabled', () => {
        const api = makeApi();
        applyDeSmear(api, { ...value, enabled: false }, control);
        expect(findByClass(api, 'MiniMaxH3TemporalUpscaler')).toHaveLength(0);
        expect(api['105:121'].inputs.images).toEqual(['105:10', 0]);
    });

    it('inserts the repair chain and rewires the video path only', () => {
        const api = makeApi();
        const base = getFreeNodeId(api) + '';
        applyDeSmear(api, value, control);

        const upscaler = byId(api, base, 'upscaler');
        expect(upscaler.inputs.samples).toEqual(['105:14', 0]);
        expect(upscaler.inputs.conditioning).toEqual(['105:104', 0]);
        expect(upscaler.class_type).toBe('MiniMaxH3TemporalUpscaler');

        const crop = byId(api, base, 'crop');
        expect(crop.inputs.samples).toEqual([base + ':upscaler', 0]);
        expect(crop.inputs.conditioning).toEqual([base + ':upscaler', 1]);
        expect(crop.inputs.handle_blocks).toBe(1);

        const schedule = byId(api, base, 'schedule');
        expect(schedule.inputs.model).toEqual(['137', 0]);
        expect(schedule.inputs.scheduler).toBe('distilled_2step');
        expect(schedule.inputs.total_steps).toBe(12);
        expect(schedule.inputs.inject).toBe(0.42);
        expect(schedule.inputs.skip_if_unmasked).toBe(true);

        const guider = byId(api, base, 'guider');
        expect(guider.inputs.model).toEqual(['137', 0]);
        expect(guider.inputs.conditioning).toEqual([base + ':crop', 1]);

        const pass2 = byId(api, base, 'pass2');
        expect(pass2.inputs.noise).toEqual(['105:15', 0]);
        expect(pass2.inputs.guider).toEqual([base + ':guider', 0]);
        expect(pass2.inputs.sigmas).toEqual([base + ':schedule', 0]);
        expect(pass2.inputs.latent_image).toEqual([base + ':crop', 0]);

        const merge = byId(api, base, 'merge');
        expect(merge.inputs.full_samples).toEqual([base + ':upscaler', 0]);
        expect(merge.inputs.sampled_crop).toEqual([base + ':pass2', 0]);
        expect(merge.inputs.stitch_plan).toEqual([base + ':crop', 2]);

        const decode = byId(api, base, 'decode');
        expect(decode.inputs.samples).toEqual([base + ':merge', 0]);
        expect(decode.inputs.hold_map).toEqual([base + ':upscaler', 2]);
        expect(decode.inputs.vae).toEqual(['105:11', 0]);
        expect(decode.inputs.trim_tail_padding).toBe(true);
        expect(decode.inputs.unload_models_first).toBe(true);
        expect(decode.inputs.post_sharpen).toBe(0.05);

        // the video path now reads the temporal decode; the audio decode and
        // its CreateVideo audio input stay as they were
        expect(api['105:121'].inputs.images).toEqual([base + ':decode', 0]);
        expect(api['105:121'].inputs.audio).toEqual(['105:23', 0]);
        expect(api['105:23'].inputs.samples).toEqual(['105:14', 0]);
        // the plain VAEDecode is not deleted, just no longer referenced
        expect(api['105:10']).toBeDefined();
    });

    it('passes the form values through to the nodes', () => {
        const api = makeApi();
        const base = getFreeNodeId(api) + '';
        applyDeSmear(
            api,
            {
                ...value,
                motion_mode: 'full_2x',
                four_x_method: 'cascaded_2x2',
                latent_sharpen: 0.3,
                scheduler: 'dmad_4step',
                total_steps: 8,
                inject: 0.7,
                post_sharpen: 0.2,
            },
            control,
        );
        const upscaler = byId(api, base, 'upscaler');
        expect(upscaler.inputs.motion_mode).toBe('full_2x');
        expect(upscaler.inputs.four_x_method).toBe('cascaded_2x2');
        expect(upscaler.inputs.latent_sharpen).toBe(0.3);
        expect(byId(api, base, 'schedule').inputs.scheduler).toBe('dmad_4step');
        expect(byId(api, base, 'schedule').inputs.total_steps).toBe(8);
        expect(byId(api, base, 'schedule').inputs.inject).toBe(0.7);
        expect(byId(api, base, 'decode').inputs.post_sharpen).toBe(0.2);
    });

    it('reuses the RefMod-applied conditioning of the base guider', () => {
        const api = makeApi();
        api['105:16'].inputs.conditioning = ['150:apply', 0];
        const base = getFreeNodeId(api) + '';
        applyDeSmear(api, value, control);

        expect(byId(api, base, 'upscaler').inputs.conditioning).toEqual([
            '150:apply',
            0,
        ]);
    });

    it('takes the latent, conditioning and noise of the upscale sampler', () => {
        const api = makeApi();
        // applyLatentUpscale already rewired the decodes to its second sampler
        api['140:sampler'] = {
            inputs: {
                noise: ['140:noise', 0],
                guider: ['141', 0],
                latent_image: ['140:concat', 0],
            },
            class_type: 'SamplerCustomAdvanced',
        };
        api['141'] = {
            inputs: { model: ['136', 0], conditioning: ['142', 0] },
            class_type: 'BasicGuider',
        };
        api['105:10'].inputs.samples = ['140:sampler', 0];
        const base = getFreeNodeId(api) + '';
        applyDeSmear(api, value, control);

        const upscaler = byId(api, base, 'upscaler');
        expect(upscaler.inputs.samples).toEqual(['140:sampler', 0]);
        // upscaled conditioning and model, NOT the base ones
        expect(upscaler.inputs.conditioning).toEqual(['142', 0]);
        expect(byId(api, base, 'pass2').inputs.noise).toEqual([
            '140:noise',
            0,
        ]);
    });

    it('falls back to the base sampler when the producer carries no chain', () => {
        const api = makeApi();
        // the audio refiner's sampler: no guider, no noise of its own
        api['140:refine'] = {
            inputs: { latent: ['105:14', 0] },
            class_type: 'H3AudioRefineSampler',
        };
        api['105:10'].inputs.samples = ['140:refine', 0];
        api['105:23'].inputs.samples = ['140:refine', 0];
        const base = getFreeNodeId(api) + '';
        applyDeSmear(api, value, control);

        const upscaler = byId(api, base, 'upscaler');
        expect(upscaler.inputs.samples).toEqual(['140:refine', 0]);
        // base guider's conditioning and model
        expect(upscaler.inputs.conditioning).toEqual(['105:104', 0]);
        // base sampler's noise
        expect(byId(api, base, 'pass2').inputs.noise).toEqual(['105:15', 0]);
    });

    it('moves every consumer of the plain decode to the temporal decode', () => {
        const api = makeApi();
        // image mode: MiniMaxH3ImageOverride tapped the decode output directly
        api['150'] = {
            inputs: { batch_index: 0, length: 1, image: ['105:10', 0] },
            class_type: 'ImageFromBatch',
        };
        api['138'].inputs.images = ['150', 0];
        const base = getFreeNodeId(api) + '';
        applyDeSmear(api, value, control);

        expect(api['105:121'].inputs.images).toEqual([base + ':decode', 0]);
        expect(api['150'].inputs.image).toEqual([base + ':decode', 0]);
    });

    it('does nothing when the control ids are incomplete', () => {
        const api = makeApi();
        applyDeSmear(api, value, { ...control, vae_node_id: undefined });
        expect(findByClass(api, 'MiniMaxH3TemporalUpscaler')).toHaveLength(0);
        expect(api['105:121'].inputs.images).toEqual(['105:10', 0]);
    });
});