import { Download, Upload } from '@mui/icons-material';
import {
    Backdrop,
    Box,
    Button,
    CircularProgress,
    Portal,
    Typography,
} from '@mui/material';
import { useRef } from 'react';
import { useTranslate } from '../../i18n/I18nContext';
import { useExportImport } from '../../hooks/useExportImport';

// The two buttons every export/import control shows, and the shade that covers
// the page while an archive is read or written. They live in the body of the
// section they belong to: in the accordion's summary they would sit inside the
// toggle button, and every click that opened a dialog would also fold the
// section up.
export const ExportImportButtons = ({
    state,
    exportDisabled,
    onExport,
    onImportFile,
}: {
    state: Pick<ReturnType<typeof useExportImport>, 'progress' | 'interrupt'>;
    exportDisabled?: boolean;
    onExport: () => void;
    onImportFile: (file: File) => void;
}) => {
    const tr = useTranslate();
    const ref = useRef<HTMLInputElement>(null);

    return (
        <Box display='flex' gap={1} alignItems='center' my={3}>
            <Button
                size='small'
                variant='outlined'
                startIcon={<Upload />}
                disabled={exportDisabled}
                onClick={onExport}
            >
                {tr('controls.export')}
            </Button>
            <Button
                size='small'
                variant='outlined'
                startIcon={<Download />}
                onClick={() => ref.current?.click()}
            >
                {tr('controls.import')}
            </Button>

            <input
                ref={ref}
                type='file'
                accept='.zip,application/zip'
                style={{ display: 'none' }}
                onChange={(e) => {
                    if (e.target.files?.length) {
                        onImportFile(e.target.files[0]);
                    }
                    ref.current!.value = '';
                }}
            />

            {/* Portal to <body> so the shade escapes the accordion's stacking
                context and actually covers (and blocks) the whole page. */}
            <Portal>
                <Backdrop open={state.progress > 0} sx={{ zIndex: 1400 }}>
                    <Box
                        display='flex'
                        flexDirection='column'
                        gap={2}
                        alignItems='center'
                    >
                        <CircularProgress
                            variant='determinate'
                            value={state.progress}
                            sx={{ height: 10, width: '100%' }}
                        />
                        <Typography variant='h6'>
                            {tr('controls.please_wait')}
                        </Typography>
                        <Button
                            color='error'
                            variant='outlined'
                            onClick={() => {
                                state.interrupt.current = true;
                            }}
                        >
                            {tr('controls.interrupt')}
                        </Button>
                    </Box>
                </Backdrop>
            </Portal>
        </Box>
    );
};
