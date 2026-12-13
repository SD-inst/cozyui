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
    // The size the H3 video tab's default aspect + megapixels pair picks
    // (16:9 at 0.4 MP, rounded to the multiple of 32) — the fallback for a tab
    // that does not pass the pair it starts on.
    width: 864,
    height: 480,
};

/**
 * A canvas picked by hand instead of the aspect list + megapixel slider: the
 * toggle replaces every reference to the run's `ResolutionSelector` with the
 * picked width/height (see `applyMiniMaxH3CustomResolution`), and while it is
 * on the width/height control with its keep-area/keep-aspect/swap buttons is
 * shown. Sizes snap to the multiple of 32 at generation time.
 *
 * The starting size is the one the tab's own aspect + megapixels pair works
 * out to, so that switching the toggle on does not move the canvas by itself —
 * which is why the tabs pass their own pair.
 */
export const MiniMaxH3CustomResolution = ({
    name = 'custom_resolution',
    maxWidth = 2048,
    maxHeight = 2048,
    defaultWidth = defaultValue.width,
    defaultHeight = defaultValue.height,
    sx,
    ...props
}: {
    name?: string;
    maxWidth?: number;
    maxHeight?: number;
    defaultWidth?: number;
    defaultHeight?: number;
} & BoxProps) => {
    const value = useWatch({
        name,
        defaultValue: {
            ...defaultValue,
            width: defaultWidth,
            height: defaultHeight,
        },
    });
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
                    defaultWidth={defaultWidth}
                    defaultHeight={defaultHeight}
                    maxWidth={maxWidth}
                    maxHeight={maxHeight}
                    step={32}
                />
            )}
        </Box>
    );
};