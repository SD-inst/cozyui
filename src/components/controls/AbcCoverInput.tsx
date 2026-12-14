import { Box, BoxProps, useEventCallback } from '@mui/material';
import { useFormContext } from 'react-hook-form';
import { Workflow } from '../../api/graph';
import { controlType } from '../../redux/config';
import { useRegisterHandler } from '../contexts/TabContext';
import { applyAbcCover } from './AbcCoverHandler';
import { FileUpload } from './FileUpload';
import { ToggleInput } from './ToggleInput';
import { UploadType } from './UploadType';

/**
 * The cover switch and the recording it needs, as one control — the same shape
 * `AudioInput` has for a voice sample. While the switch is off the upload is
 * not even mounted, so a plain generation cannot pick up a leftover file.
 */
export const AbcCoverInput = ({
    toggleName,
    audioName,
    ...props
}: BoxProps & {
    toggleName: string;
    audioName: string;
}) => {
    const { getValues, watch } = useFormContext();
    const handler = useEventCallback(
        (api: Workflow, enabled: boolean, control: controlType) => {
            if (!enabled) {
                return;
            }
            applyAbcCover(api, getValues(audioName), control);
        },
    );
    useRegisterHandler({ name: toggleName, handler });
    return (
        <Box display='flex' flexDirection='column' gap={1} {...props}>
            <ToggleInput name={toggleName} tooltip='cover' />
            {watch(toggleName) && (
                <FileUpload name={audioName} type={UploadType.AUDIO} />
            )}
        </Box>
    );
};
