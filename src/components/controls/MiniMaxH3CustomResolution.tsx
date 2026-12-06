import { Box, BoxProps, useEventCallback } from '@mui/material';
import { useFormContext, useWatch } from 'react-hook-form';
import { Workflow } from '../../api/graph';
import { controlType } from '../../redux/config';
import { useRegisterHandler } from '../contexts/TabContext';
import { WidthHeight } from './WidthHeightInput';
import {
    MiniMaxH3CustomResolutionValue,
    applyMiniMaxH3CustomResolution,
} from './MiniMaxH3CustomResolutionHandler';
import { ToggleInput } from './ToggleInput';

const defaultValue: MiniMaxH3CustomResolutionValue = {
    enabled: false,
    // The size the default aspect + megapixels pair picks (16:9 at 0.4 MP,
    // rounded to the multiple of 32), so toggling this on does not change the
    // resolution by itself.
    width: 864,
    height: 480,
};

/**
 * A canvas for the H3 video run picked by hand instead of the aspect list +
 * megapixel slider: the toggle replaces every reference to the run's
 * `ResolutionSelector` with the picked width/height (see
 * `applyMiniMaxH3CustomResolution`), and while it is on the width/height
 * control with its keep-area/keep-aspect/swap buttons is shown. Sizes snap to
 * the H3 multiple of 32 at generation time.
 */
export const MiniMaxH3CustomResolution = ({
    name = 'custom_resolution',
    maxWidth = 2048,
    maxHeight = 2048,
    sx,
    ...props
}: {
    name?: string;
    maxWidth?: number;
    maxHeight?: number;
} & BoxProps) => {
    const value = useWatch({ name, defaultValue });
    const { getValues } = useFormContext();
    const handler = useEventCallback(
        (
            api: Workflow,
            value: MiniMaxH3CustomResolutionValue,
            control: controlType,
        ) => {
            applyMiniMaxH3CustomResolution(
                api,
                value,
                control,
                getValues(`${name}.width`),
                getValues(`${name}.height`),
            );
        },
    );
    useRegisterHandler({ name, handler });
    return (
        <Box {...props} sx={{ mb: 2, ...sx }}>
            <ToggleInput
                name={`${name}.enabled`}
                label='custom_resolution'
                defaultValue={defaultValue.enabled}
            />
            {value?.enabled && (
                <WidthHeight
                    widthName={`${name}.width`}
                    heightName={`${name}.height`}
                    widthLabel='width'
                    heightLabel='height'
                    defaultWidth={defaultValue.width}
                    defaultHeight={defaultValue.height}
                    maxWidth={maxWidth}
                    maxHeight={maxHeight}
                    step={32}
                />
            )}
        </Box>
    );
};