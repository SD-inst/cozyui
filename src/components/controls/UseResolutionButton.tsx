import { Button } from '@mui/material';
import toast from 'react-hot-toast';
import { useFormContext, useWatch } from 'react-hook-form';
import { useFileResolution } from '../../hooks/useFileResolution';
import { useTranslate } from '../../i18n/I18nContext';
import { snapH3Size } from './MiniMaxH3CustomResolutionHandler';

/**
 * «Use this resolution»: takes the natural pixel size of the media file the
 * form field `name` holds and writes it — rounded to the H3 multiple of 32 —
 * into the custom-resolution width/height fields, switching the custom-resolution
 * toggle on so the picked canvas is the one the run actually uses, and confirms
 * with a toast naming the applied size. It shows as soon as the file's size is
 * known — independent of the toggle — and renders nothing while the file is
 * still loading or the browser cannot decode it.
 *
 * Inside an `ArrayInput` the `name` is remapped to the per-row field like any
 * other control, so one row offers its own file's resolution.
 */
export const UseResolutionButton = ({
    name,
    widthName = 'custom_resolution.width',
    heightName = 'custom_resolution.height',
    enabledName = 'custom_resolution.enabled',
}: {
    name: string;
    widthName?: string;
    heightName?: string;
    enabledName?: string;
}) => {
    const tr = useTranslate();
    const { setValue } = useFormContext();
    const filename = useWatch({ name });
    const size = useFileResolution(
        typeof filename === 'string' ? filename : undefined,
    );
    if (!size) {
        return null;
    }
    return (
        <Button
            size='small'
            variant='outlined'
            sx={{ width: 200 }}
            onClick={() => {
                const width = snapH3Size(size.width);
                const height = snapH3Size(size.height);
                setValue(enabledName, true);
                setValue(widthName, width);
                setValue(heightName, height);
                toast.success(
                    tr('controls.resolution_applied', { width, height }),
                );
            }}
        >
            {tr('controls.use_file_resolution', {
                width: size.width,
                height: size.height,
            })}
        </Button>
    );
};