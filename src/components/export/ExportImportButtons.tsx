import { Download, Upload } from '@mui/icons-material';
import {
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    LinearProgress,
    Typography,
} from '@mui/material';
import { useRef } from 'react';
import { useTranslate } from '../../i18n/I18nContext';
import { useExportImport } from '../../hooks/useExportImport';

// The two buttons every export/import control shows, and the dialog that
// reports how far the work has got while it runs. They live in the body of the
// section they belong to: in the accordion's summary they would sit inside the
// toggle button, and every click that opened a dialog would also fold the
// section up.
export const ExportImportButtons = ({
    state,
    exportDisabled,
    onExport,
    onImportFile,
}: {
    state: Pick<
        ReturnType<typeof useExportImport>,
        'progress' | 'phase' | 'interrupt'
    >;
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

            {/* A small solid dialog rather than a shade over the page: the bar
                has to be readable, and it has to say which of the steps it is
                in — reading the database, packing, writing back — so that
                pressing Interrupt means something the user can see. It is not
                dismissible by clicking past it: the work is running either
                way, and the only way out of it is the button. */}
            <Dialog
                open={state.progress > 0}
                disableEscapeKeyDown
                // Above the page, below the domain picker the importer opens
                // while this one is already up.
                sx={{ zIndex: 1400 }}
            >
                <DialogContent>
                    <Box display='flex' flexDirection='column' gap={2} minWidth={260}>
                        <Typography variant='subtitle1'>
                            {tr('controls.please_wait')}
                        </Typography>
                        <LinearProgress
                            variant='determinate'
                            value={state.progress}
                            aria-valuenow={state.progress}
                        />
                        <Typography variant='body2' color='text.secondary'>
                            {state.phase === 'packing'
                                ? tr('export.phase_packing')
                                : state.phase === 'unpacking'
                                  ? tr('import.phase_unpacking')
                                  : state.phase === 'writing'
                                    ? tr('import.phase_writing')
                                    : state.phase === 'collecting'
                                      ? tr('export.phase_collecting')
                                      : null}
                        </Typography>
                    </Box>
                </DialogContent>
                <DialogActions>
                    <Button
                        color='error'
                        variant='outlined'
                        onClick={() => {
                            state.interrupt.current = true;
                        }}
                    >
                        {tr('controls.interrupt')}
                    </Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
};
