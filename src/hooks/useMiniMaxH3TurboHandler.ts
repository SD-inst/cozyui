import { useEventCallback } from '@mui/material';
import { useFormContext } from 'react-hook-form';
import { NodeRef, Workflow } from '../api/graph';
import { getFreeNodeId, insertNode } from '../api/utils';
import { controlType, tabConfigType } from '../redux/config';
import { useAPI } from './useAPI';

type loraParamsType = tabConfigType['handler_options']['lora_params'];

export type h3TurboValuesType = {
    lora_name?: string;
    strength?: number;
    /**
     * Experimental: load the LoRA through a bypass node instead of merging
     * it. Applies to the lightx2v-style LoRAs only — the official H3 turbo
     * LoRAs don't load through the bypass node (see `isH3TurboLora`).
     */
    bypass?: boolean;
};

/**
 * Official H3 turbo LoRAs are loaded through MiniMaxH3TurboLoRA — the bypass
 * node can't load them, so the bypass toggle doesn't apply to them. The name
 * match is the one criterion: a LoRA with `h3_turbo` in its name takes the
 * MiniMaxH3TurboLoRA + MiniMaxH3TurboSampler path.
 */
export const isH3TurboLora = (name?: string): boolean =>
    !!name?.includes('h3_turbo');

/**
 * Pure part of the MiniMax H3 Turbo toggle: insert the turbo LoRA into the
 * model chain AFTER the sigma-shift node (at `turbo_model_node_ids` — the
 * shift node's consumers) and, for H3 turbo, add a MiniMaxH3TurboSampler
 * node, connecting it to SamplerCustomAdvanced's `sampler` input. Keeping
 * the turbo weights downstream of the shift node lets the audio-refine
 * branch tap the shift node's model output without them.
 *
 * With `bypass` the LoRA is loaded through a single LoraLoaderBypassModelOnly
 * node instead: the weights stay a forward-pass patch rather than being
 * merged into the model — better quality, slower. Only one such node fits a
 * model, so it carries the turbo LoRA alone and the user LoRAs stay merged.
 * The bypass path is for the lightx2v-style LoRAs only; the official H3
 * turbo LoRAs (`isH3TurboLora`) ignore it and keep their MiniMaxH3TurboLoRA
 * loader, which is the only one they load through.
 */
export const applyMiniMaxH3Turbo = (
    api: Workflow,
    turboLora: h3TurboValuesType,
    pdd: boolean,
    control: controlType,
    lora_params: loraParamsType,
): void => {
    // PDD acceleration replaces turbo — when PDD is on, turbo has no effect.
    if (pdd) {
        return;
    }

    const {
        output_node_ids,
        api_input_name,
        lora_input_name,
        output_idx,
        strength_field_name,
        name_field_name,
        class_name,
    } = lora_params;

    const turboLoraName = turboLora?.lora_name;
    const turboLoraStrength = turboLora?.strength ?? 1;
    const samplerNodeId = control?.sampler_node_id;
    const spectrumNodeId = control?.spectrum_node_id;
    const sigmaShiftNodeId = control?.sigma_shift_node_id;
    // The turbo LoRA is applied AFTER the sigma-shift node (the shift
    // node's consumers), so the audio-refine branch can tap the shift
    // node's model output without carrying the turbo weights. Falls back
    // to the shift node itself (the pre-reorder position) when unset.
    const modelNodeIds: string[] =
        control?.turbo_model_node_ids ?? output_node_ids;

    if (!turboLoraName || !modelNodeIds?.length || !samplerNodeId) {
        return;
    }

    const isH3Turbo = isH3TurboLora(turboLoraName);
    const isLightX2V = turboLoraName.includes('lightx2v');
    const is4Step = isLightX2V && turboLoraName.includes('4step');

    if (isH3Turbo) {
        // The bypass node can't load these — MiniMaxH3TurboLoRA is their only
        // loader, and the bypass toggle is disabled in the UI for them.
        insertNode(
            api,
            modelNodeIds,
            api_input_name,
            {
                inputs: {
                    lora_name: turboLoraName,
                    strength: turboLoraStrength,
                    low_vram: true,
                },
                class_type: 'MiniMaxH3TurboLoRA',
                _meta: { title: 'MiniMax-H3 Turbo LoRA' },
            },
            0,
        );
    } else if (turboLora.bypass) {
        insertNode(
            api,
            modelNodeIds,
            api_input_name,
            {
                inputs: {
                    [name_field_name]: turboLoraName,
                    [strength_field_name]: turboLoraStrength,
                },
                class_type: 'LoraLoaderBypassModelOnly',
                _meta: { title: 'Load LoRA (Bypass, Model Only)' },
            },
            output_idx,
        );
        if (is4Step) {
            const shiftId = sigmaShiftNodeId ?? output_node_ids[0];
            api[shiftId].inputs.shift_video = 6;
        }
    } else {
        const inputNodeId = (
            api[modelNodeIds[0]]?.inputs?.[api_input_name] as
                | NodeRef
                | undefined
        )?.[0];
        const additionalFields: Record<string, any> = {};
        if (inputNodeId && output_idx !== undefined) {
            additionalFields[lora_input_name] = [inputNodeId, output_idx];
        }
        const loraNodeId = getFreeNodeId(api) + '';
        api[loraNodeId] = {
            inputs: {
                [name_field_name]: turboLoraName,
                [strength_field_name]: turboLoraStrength,
                ...additionalFields,
            },
            class_type: class_name,
            _meta: { title: class_name },
        };
        modelNodeIds.forEach(
            (id: string) =>
                (api[id].inputs[api_input_name] = [loraNodeId, output_idx ?? 0]),
        );

        if (is4Step) {
            const shiftId = sigmaShiftNodeId ?? output_node_ids[0];
            api[shiftId].inputs.shift_video = 6;
        }
    }

    if (isH3Turbo) {
        const turboSamplerId = getFreeNodeId(api) + '';
        api[turboSamplerId] = {
            inputs: {},
            class_type: 'MiniMaxH3TurboSampler',
            _meta: { title: 'MiniMax-H3 Turbo Sampler (4-step)' },
        };
        api[samplerNodeId].inputs.sampler = [turboSamplerId, 0];
    }

    if (spectrumNodeId) {
        api[spectrumNodeId].inputs.enabled = false;
    }
};

/**
 * Hook that returns a handler for the MiniMax H3 Turbo toggle. Node ids it
 * needs — the sampler, the spectrum node and the model chain position of the
 * turbo LoRA (`turbo_model_node_ids`) — come from the control entry in
 * config.json, never hardcoded here.
 */
export const useMiniMaxH3TurboHandler = () => {
    const { handler_options } = useAPI() as any;
    const lora_params = handler_options?.lora_params ?? {};
    const { getValues } = useFormContext();

    const handler = useEventCallback(
        (api: Workflow, value: boolean, control: controlType) => {
            if (!value) {
                return;
            }

            applyMiniMaxH3Turbo(
                api,
                {
                    lora_name: getValues('turbo_lora.lora_name') as string,
                    strength: getValues('turbo_lora.strength') as number,
                    bypass: getValues('turbo_lora.bypass') as boolean,
                },
                !!getValues('pdd'),
                control,
                lora_params,
            );
        },
    );

    return handler;
};