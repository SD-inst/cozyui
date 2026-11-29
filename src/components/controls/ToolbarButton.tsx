import {
    IconButton,
    SxProps,
    Tooltip,
    type IconButtonProps,
} from '@mui/material';
import { merge } from 'lodash-es';

export interface ToolbarButtonProps {
    title: string;
    icon: React.ReactNode;
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
    disabled?: boolean;
    size?: 'small' | 'medium';
    hoverColor?: string;
    iconButtonProps?: IconButtonProps;
    sx?: SxProps;
}

/**
 * A styled tooltip button for toolbar use with dark theme.
 */
export function ToolbarButton({
    title,
    icon,
    onClick,
    disabled,
    size = 'small',
    hoverColor,
    iconButtonProps,
    sx,
}: ToolbarButtonProps) {
    // The `SxProps` annotation is load-bearing, not decoration. Left to
    // itself, `merge` returns the intersection of the literal's own inferred
    // type with the `SxProps` union, and relating that intersection to the
    // `sx` prop of `IconButton` costs 7.1s of type checking — more than half
    // of what the whole project takes (`tsc --generateTrace` puts this one
    // file at 7.6s of an 11.8s check). Naming the type turns that into a
    // plain assignment and takes the project check down to 4.7s.
    //
    // Nothing is lost by it: the literal is an argument of `merge`, so it was
    // never checked against `SxProps` anyway — a key spelled wrong today
    // (`bgColr: 'red'`) compiles clean with and without the annotation.
    const finalSx: SxProps = merge(
        {
            color: 'white',
            ...(hoverColor
                ? {
                      '&:hover': { color: hoverColor },
                      '&:active': { color: hoverColor },
                  }
                : {
                      '&:hover': { bgcolor: 'rgba(255,255,255,0.1)' },
                      '&.Mui-disabled': {
                          color: 'rgba(255,255,255,0.3)',
                      },
                  }),
            '&:active': { bgcolor: 'transparent' },
            ...iconButtonProps?.sx,
        },
        sx,
    );
    return (
        <Tooltip title={title}>
            <IconButton
                onClick={onClick}
                disabled={disabled}
                size={size}
                sx={finalSx}
                {...iconButtonProps}
            >
                {icon}
            </IconButton>
        </Tooltip>
    );
}
