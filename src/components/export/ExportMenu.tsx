import { Download, MoreVert, Upload } from '@mui/icons-material';
import {
    Backdrop,
    Box,
    Button,
    CircularProgress,
    IconButton,
    Menu,
    MenuItem,
    Portal,
    Tooltip,
    Typography,
} from '@mui/material';
import { useRef, useState } from 'react';
import { useTranslate } from '../../i18n/I18nContext';
import { useExportImport } from '../../hooks/useExportImport';

// The shell every export/import control shares: a small "more" menu button with
// Export and Import (these are used rarely, so they don't get big
// always-visible buttons), the hidden file input behind Import, and the shade
// that covers the page while an archive is being read or written. What Export
// and Import actually do belongs to the caller — one panel exports its own
// filtered list, the settings control exports a selection of domains.
export const ExportMenu = ({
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
    const [menuAnchor, setMenuAnchor] = useState<null | HTMLElement>(null);
    const ref = useRef<HTMLInputElement>(null);

    // Every interaction inside this component (the menu button, a menu item, a
    // dialog button, the progress "Interrupt") would otherwise bubble up the
    // React tree to the enclosing accordion's toggle button: the menu, dialog,
    // and backdrop are portaled to <body> but remain React children of this
    // node. Stopping propagation at this single boundary keeps none of them
    // from reaching it, whatever popover is currently open.
    return (
        <div onClick={(e) => e.stopPropagation()}>
            <Tooltip title={tr('controls.export_import')}>
                <IconButton
                    size='small'
                    edge='start'
                    aria-label={tr('controls.export_import')}
                    onClick={(e) => {
                        setMenuAnchor((prev) => (prev ? null : e.currentTarget));
                    }}
                >
                    <MoreVert fontSize='small' />
                </IconButton>
            </Tooltip>

            <Menu
                open={menuAnchor !== null}
                onClose={() => setMenuAnchor(null)}
                anchorEl={menuAnchor}
            >
                <MenuItem
                    disabled={exportDisabled}
                    onClick={() => {
                        setMenuAnchor(null);
                        onExport();
                    }}
                >
                    <Upload fontSize='small' sx={{ mr: 1, verticalAlign: 'middle' }} />
                    {tr('controls.export')}
                </MenuItem>
                <MenuItem
                    onClick={() => {
                        setMenuAnchor(null);
                        ref.current?.click();
                    }}
                >
                    <Download fontSize='small' sx={{ mr: 1, verticalAlign: 'middle' }} />
                    {tr('controls.import')}
                </MenuItem>
            </Menu>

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
        </div>
    );
};
