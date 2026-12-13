import { useEventCallback } from '@mui/material';
import { Workflow } from '../../api/graph';
import { controlType } from '../../redux/config';
import { useRegisterHandler } from '../contexts/TabContext';
import { applyBypass } from './BypassHandler';
import { ToggleInput, ToggleInputProps } from './ToggleInput';

/**
 * A switch that takes one node out of the chain (see `applyBypass`), for the
 * post-processing step a run may or may not want: the node stays in the tab's
 * workflow JSON and the toggle decides whether its consumer reads it or the
 * node feeding it.
 */
export const BypassToggle = ({ ...props }: ToggleInputProps) => {
    const handler = useEventCallback(
        (api: Workflow, value: boolean, control: controlType) => {
            applyBypass(api, value, control);
        },
    );
    useRegisterHandler({ name: props.name, handler });
    return <ToggleInput {...props} />;
};
