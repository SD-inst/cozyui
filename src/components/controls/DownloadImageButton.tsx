import { Download } from '@mui/icons-material';
import { Box, Button, ButtonGroup, SxProps } from '@mui/material';
import toast from 'react-hot-toast';
import { useLightboxState } from 'yet-another-react-lightbox';
import { useTranslate } from '../../i18n/I18nContext';
import { saveImageAsJpeg } from '../../utils/saveAsJpeg';

export const DownloadImageButton = ({
    url,
    lightbox = false,
    sx,
}: {
    url: string;
    lightbox?: boolean;
    sx?: SxProps;
}) => {
    const tr = useTranslate();
    // Why the save failed is only known after the click, and the two ways are
    // worth telling apart: one says the picture is not there to read, the
    // other says it was read but could not be re-encoded.
    const handleSaveJPG = () => {
        saveImageAsJpeg(url).then((result) => {
            if (result === 'load_failed') {
                toast.error(tr('controls.download_load_failed'));
            } else if (result === 'encode_failed') {
                toast.error(tr('controls.download_encode_failed'));
            }
        });
    };
    if (lightbox) {
        return (
            <Box sx={{ mt: 1, ...sx }}>
                <ButtonGroup variant='outlined' color='success' size='small'>
                    <Button onClick={handleSaveJPG} aria-label={tr('controls.download_jpg')}>
                        <Download />
                    </Button>
                    <a download href={url}>
                        <Button aria-label={tr('controls.download_png')}>
                            PNG <Download />
                        </Button>
                    </a>
                </ButtonGroup>
            </Box>
        );
    } else {
        return (
            <ButtonGroup variant='contained' sx={sx}>
                <Button color='success' onClick={handleSaveJPG} aria-label={tr('controls.download')}>
                    {tr('controls.download')}
                </Button>
                <a download href={url}>
                    <Button color='success' aria-label={tr('controls.download_png')}>
                        {tr('controls.download_png')}
                    </Button>
                </a>
            </ButtonGroup>
        );
    }
};

export const DownloadImageButtonLightbox = () => {
    const { currentSlide } = useLightboxState();
    const raw = currentSlide as unknown as Record<string, unknown>;
    const src = typeof raw?.src === 'string' ? raw.src : '';
    return (
        <DownloadImageButton
            lightbox
            url={src}
            sx={{ mr: 2 }}
        />
    );
};
