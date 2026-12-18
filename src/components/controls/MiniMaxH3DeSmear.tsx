import { Box, BoxProps, useEventCallback } from '@mui/material';
import { useWatch } from 'react-hook-form';
import { Workflow } from '../../api/graph';
import { controlType } from '../../redux/config';
import { useRegisterHandler } from '../contexts/TabContext';
import {
    applyDeSmear,
    TValue,
} from './MiniMaxH3DeSmearHandler';
import { SelectInput } from './SelectInput';
import { SliderInput } from './SliderInput';
import { ToggleInput } from './ToggleInput';

const defaultValue: TValue = {
    enabled: false,
    motion_mode: 'auto_adaptive_4x (1x/2x/3x/4x)',
    four_x_method: 'auto',
    latent_sharpen: 0,
    scheduler: 'distilled_2step',
    total_steps: 12,
    inject: 0.42,
    post_sharpen: 0,
};

/** The temporal upscaler's motion modes, verbatim from its COMBO. */
const MOTION_MODES = [
    'auto_adaptive_4x (1x/2x/3x/4x)',
    'auto_adaptive_4x_bursts (1x/2x/3x/4x, fast 10s)',
    'auto_adaptive (1x/2x/3x)',
    'auto_2x',
    'auto_3x',
    'auto_4x',
    'full_2x',
    'full_3x',
    'full_4x',
    'off (spatial only)',
    'manual',
];

/** The 4x methods, verbatim from the upscaler's COMBO. */
const FOUR_X_METHODS = ['auto', 'native_4x', 'cascaded_2x2'];

/** The repair schedule options, verbatim from the schedule node's COMBO. */
const SCHEDULERS = [
    'dmad_6step',
    'dmad_5step',
    'dmad_4step',
    'distilled_2step',
    'distilled_3step',
    'distilled_1step_desmear',
    'distilled_2step_polish',
    'distilled_1step_polish',
    'taomate_2step',
    'openregen_ic_2step',
    'openregen_ic_up3',
    'beta',
    'simple',
    'normal',
    'sgm_uniform',
    'karras',
    'exponential',
];

export const MiniMaxH3DeSmear = ({
    name = 'de_smear',
    ...props
}: { name?: string } & BoxProps) => {
    const value = useWatch({ name, defaultValue });
    const handler = useEventCallback(
        (api: Workflow, value: TValue, control: controlType) => {
            applyDeSmear(api, value, control);
        },
    );
    useRegisterHandler({ name, handler });
    return (
        <Box {...props}>
            <ToggleInput
                name={`${name}.enabled`}
                label='de_smear'
                defaultValue={defaultValue.enabled}
            />
            {value?.enabled && (
                <Box display='flex' flexDirection='column' gap={2} sx={{ mt: 1 }}>
                    <SelectInput
                        name={`${name}.motion_mode`}
                        label='de_smear_motion_mode'
                        choices={MOTION_MODES}
                        defaultValue={defaultValue.motion_mode}
                        sx={{ mb: 0 }}
                    />
                    <SelectInput
                        name={`${name}.four_x_method`}
                        label='de_smear_four_x_method'
                        choices={FOUR_X_METHODS}
                        defaultValue={defaultValue.four_x_method}
                        sx={{ mb: 0 }}
                    />
                    <SelectInput
                        name={`${name}.scheduler`}
                        label='de_smear_scheduler'
                        choices={SCHEDULERS}
                        defaultValue={defaultValue.scheduler}
                        sx={{ mb: 0 }}
                    />
                    <SliderInput
                        name={`${name}.total_steps`}
                        label='de_smear_total_steps'
                        defaultValue={defaultValue.total_steps}
                        min={4}
                        max={30}
                        step={1}
                    />
                    <SliderInput
                        name={`${name}.inject`}
                        label='de_smear_inject'
                        defaultValue={defaultValue.inject}
                        min={0.05}
                        max={1}
                        step={0.01}
                    />
                    <SliderInput
                        name={`${name}.latent_sharpen`}
                        label='de_smear_latent_sharpen'
                        defaultValue={defaultValue.latent_sharpen}
                        min={0}
                        max={0.6}
                        step={0.05}
                    />
                    <SliderInput
                        name={`${name}.post_sharpen`}
                        label='de_smear_post_sharpen'
                        defaultValue={defaultValue.post_sharpen}
                        min={0}
                        max={0.4}
                        step={0.05}
                    />
                </Box>
            )}
        </Box>
    );
};