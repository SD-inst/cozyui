import { describe, expect, it } from 'vitest';
import { Workflow } from '../api/graph';
import { controlType, tabConfigType } from '../redux/config';
import { applyMiniMaxH3Turbo } from './useMiniMaxH3TurboHandler';

const lora_params = {
    lora_input_name: 'model',
    api_input_name: 'model',
    output_node_ids: ['136'],
    output_idx: 0,
    class_name: 'LoraLoaderModelOnly',
    strength_field_name: 'strength_model',
    name_field_name: 'lora_name',
} as tabConfigType['handler_options']['lora_params'];

// The `turbo` control of the H3 video tabs: the LoRA lands after the
// sigma-shift node (at the spectrum node's model input), the turbo sampler
// replaces SamplerCustomAdvanced's sampler, spectrum is switched off.
const control: controlType = {
    id: 'handle',
    field: '',
    sampler_node_id: '105:14',
    spectrum_node_id: '137',
    sigma_shift_node_id: '136',
    turbo_model_node_ids: ['137'],
};

const makeApi = (): Workflow => ({
    '105:6': {
        inputs: { unet_name: 'h3/minimax_h3_fl2va_pruned_int8_convrot.safetensors' },
        class_type: 'UNETLoader',
    },
    '136': {
        inputs: { shift_video: 12, model: ['105:6', 0] },
        class_type: 'MiniMaxH3SigmaShift',
    },
    '137': {
        inputs: { enabled: true, model: ['136', 0] },
        class_type: 'SpectrumApplyMiniMaxH3',
    },
    '105:14': {
        inputs: { sampler: ['105:17', 0] },
        class_type: 'SamplerCustomAdvanced',
    },
    '105:17': {
        inputs: { sampler_name: 'res_multistep' },
        class_type: 'KSamplerSelect',
    },
});

const LIGHTX2V_8STEP =
    'h3/turbo/minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_lightx2v_bf16.safetensors';
const LIGHTX2V_4STEP =
    'h3/turbo/minimax_h3_fl2v_turbo_4step_v1.0_768p_comfyui_lightx2v_bf16.safetensors';
const H3_TURBO = 'h3_turbo/minimax_h3_turbo_official.safetensors';

const findByClass = (api: Workflow, classType: string) =>
    Object.entries(api).filter(([, n]) => n.class_type === classType);

describe('applyMiniMaxH3Turbo', () => {
    it('inserts the merged turbo LoRA after the sigma-shift node and disables spectrum', () => {
        const api = makeApi();

        applyMiniMaxH3Turbo(
            api,
            { lora_name: LIGHTX2V_8STEP, strength: 1 },
            false,
            control,
            lora_params,
        );

        const [[id, lora]] = findByClass(api, 'LoraLoaderModelOnly');
        expect(lora.inputs.lora_name).toBe(LIGHTX2V_8STEP);
        expect(lora.inputs.strength_model).toBe(1);
        // chained between the sigma-shift node and the spectrum node
        expect(lora.inputs.model).toEqual(['136', 0]);
        expect(api['137'].inputs.model).toEqual([id, 0]);
        expect(api['137'].inputs.enabled).toBe(false);
        expect(findByClass(api, 'MiniMaxH3TurboSampler')).toHaveLength(0);
    });

    it('loads the LoRA through a bypass node when bypass is on', () => {
        const api = makeApi();

        applyMiniMaxH3Turbo(
            api,
            { lora_name: LIGHTX2V_8STEP, strength: 0.9, bypass: true },
            false,
            control,
            lora_params,
        );

        const [[id, bypass]] = findByClass(api, 'LoraLoaderBypassModelOnly');
        expect(bypass.inputs.lora_name).toBe(LIGHTX2V_8STEP);
        expect(bypass.inputs.strength_model).toBe(0.9);
        // same chain position as the merged LoRA would take
        expect(bypass.inputs.model).toEqual(['136', 0]);
        expect(api['137'].inputs.model).toEqual([id, 0]);
        expect(api['137'].inputs.enabled).toBe(false);
        // no merging node, and the bypass node is the only LoRA loader —
        // the user LoRAs stay merged elsewhere in the graph
        expect(findByClass(api, 'LoraLoaderModelOnly')).toHaveLength(0);
        expect(findByClass(api, 'MiniMaxH3TurboLoRA')).toHaveLength(0);
    });

    it('keeps the 4-step shift offset on the bypass path', () => {
        const api = makeApi();

        applyMiniMaxH3Turbo(
            api,
            { lora_name: LIGHTX2V_4STEP, bypass: true },
            false,
            control,
            lora_params,
        );

        expect(api['136'].inputs.shift_video).toBe(6);
        expect(findByClass(api, 'LoraLoaderBypassModelOnly')).toHaveLength(1);
    });

    it('keeps the MiniMaxH3TurboLoRA loader for H3 turbo LoRAs, bypass ignored', () => {
        const merged = makeApi();
        applyMiniMaxH3Turbo(
            merged,
            { lora_name: H3_TURBO },
            false,
            control,
            lora_params,
        );
        expect(findByClass(merged, 'MiniMaxH3TurboLoRA')).toHaveLength(1);
        const [[samplerId]] = findByClass(merged, 'MiniMaxH3TurboSampler');
        expect(merged['105:14'].inputs.sampler).toEqual([samplerId, 0]);

        // the bypass node can't load them — even with the toggle on, they
        // keep their MiniMaxH3TurboLoRA loader and the turbo sampler
        const bypassed = makeApi();
        applyMiniMaxH3Turbo(
            bypassed,
            { lora_name: H3_TURBO, bypass: true },
            false,
            control,
            lora_params,
        );
        expect(findByClass(bypassed, 'LoraLoaderBypassModelOnly')).toHaveLength(
            0,
        );
        expect(findByClass(bypassed, 'MiniMaxH3TurboLoRA')).toHaveLength(1);
        const [[bypassSamplerId]] = findByClass(
            bypassed,
            'MiniMaxH3TurboSampler',
        );
        expect(bypassed['105:14'].inputs.sampler).toEqual([bypassSamplerId, 0]);
    });

    it('leaves the graph untouched when PDD replaces turbo', () => {
        const api = makeApi();
        applyMiniMaxH3Turbo(
            api,
            { lora_name: LIGHTX2V_8STEP, bypass: true },
            true,
            control,
            lora_params,
        );
        expect(findByClass(api, 'LoraLoaderBypassModelOnly')).toHaveLength(0);
        expect(api['137'].inputs.model).toEqual(['136', 0]);
        expect(api['137'].inputs.enabled).toBe(true);
    });

    it('leaves the graph untouched without a LoRA name', () => {
        const api = makeApi();
        applyMiniMaxH3Turbo(
            api,
            { lora_name: '', bypass: true },
            false,
            control,
            lora_params,
        );
        expect(findByClass(api, 'LoraLoaderBypassModelOnly')).toHaveLength(0);
        expect(api['137'].inputs.model).toEqual(['136', 0]);
    });
});