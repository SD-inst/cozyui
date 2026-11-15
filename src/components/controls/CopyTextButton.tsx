import { ContentCopy } from '@mui/icons-material';
import { Button, ButtonProps, useEventCallback } from '@mui/material';
import toast from 'react-hot-toast';
import { useTranslate } from '../../i18n/I18nContext';
import { copyText } from '../../utils/clipboard';

/**
 * Button that puts a piece of generated text (a transcription, a score) on the
 * clipboard. Reports through a toast rather than changing its own label, so a
 * failed copy — a browser that refuses both clipboard paths — stays visible
 * instead of looking like a button that did nothing.
 */
export const CopyTextButton = ({
    text,
    ...props
}: ButtonProps & { text: string }) => {
    const tr = useTranslate();
    const handleCopy = useEventCallback(async () => {
        if (await copyText(text)) {
            toast.success(tr('controls.copied'));
        } else {
            toast.error(tr('controls.copy_failed'));
        }
    });
    return (
        <Button
            size='small'
            variant='contained'
            color='primary'
            startIcon={<ContentCopy />}
            onClick={handleCopy}
            {...props}
        >
            {tr('controls.copy')}
        </Button>
    );
};
