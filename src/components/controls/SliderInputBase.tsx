import {
    Box,
    Slider,
    SliderProps,
    TextField,
    Typography,
    useEventCallback,
} from '@mui/material';
import { useState } from 'react';
import { useTranslate } from '../../i18n/I18nContext';
import { HelpButton } from './HelpButton';

export type SliderInputProps = {
    tooltip?: string;
    suffix?: string;
    /** Extra caption shown inline after the value (computed hints). */
    hint?: string;
    name: string;
    label?: string;
    /**
     * Writes the field with the number the user landed on. The slider and the
     * number box both arrive here with a plain number, which is what lets a
     * control snap it before it reaches the form.
     */
    onChange?: (value: number) => void;
} & Omit<SliderProps, 'onChange'>;

export const SliderInputBase = ({
    name,
    onChange,
    value,
    sx,
    tooltip,
    label,
    ...props
}: SliderInputProps & {
    onChange: (value: number) => void;
    value: number;
}) => {
    const [edit, setEdit] = useState(false);
    const tr = useTranslate();
    const sliderLabel = label && label.includes('.') ? tr(label) : tr(`controls.${label || name}`);
    const commitValue = useEventCallback(() => {
        onChange(value - (value % (props.step || 1)));
        setEdit(false);
    });
    return (
        <Box width='100%' sx={{ position: 'relative', ...sx }}>
            {/* relative position to align the help elements inside the box */}
            <Box width='100%' display='flex' alignItems='center' gap={1}>
                <Typography variant='body1'>
                    {sliderLabel}
                    {props.suffix ? ' ' + props.suffix : ''}:
                </Typography>
                {edit ? (
                    <TextField
                        autoFocus
                        size='small'
                        type='number'
                        slotProps={{
                            htmlInput: {
                                max: props.max,
                                min: props.min,
                                step: props.step,
                            },
                        }}
                        value={value}
                        onChange={(e) => onChange(parseFloat(e.target.value))}
                        onBlur={() => commitValue()}
                        onFocus={(e) => e.target.select()}
                        onKeyUp={(e) => e.key === 'Enter' && commitValue()}
                    />
                ) : (
                    <Typography
                        variant='body1'
                        sx={{ cursor: 'pointer' }}
                        onClick={() => !props.disabled && setEdit(true)}
                    >
                        {value}
                    </Typography>
                )}
                {tooltip && <HelpButton title={tooltip} />}
                {props.hint ? (
                    <Typography variant='caption' color='text.secondary'>
                        {props.hint}
                    </Typography>
                ) : null}
            </Box>
            <Slider
                valueLabelDisplay='auto'
                value={value}
                // Never a range slider: the field holds one number.
                onChange={(_, v) => onChange(v as number)}
                aria-label={sliderLabel}
                {...props}
            />
        </Box>
    );
};
