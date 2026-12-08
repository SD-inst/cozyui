import { useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { useTranslate } from '../../i18n/I18nContext';
import { useExportImport } from '../../hooks/useExportImport';
import { Domain, RawRecord } from '../../utils/export/format';
import { ExportMenu } from './ExportMenu';

// Panel-level export/import for one domain — the panel's own data, exported as
// it currently stands (a filtered export is confirmed first so the user knows
// it is a partial one). [`DomainsExportImport`](DomainsExportImport.tsx) is the
// settings control that carries several domains in one archive.
export const ExportImport = ({
    domain,
    collect,
    filtered,
    count,
}: {
    domain: Domain;
    collect: () => Promise<RawRecord[]>;
    filtered?: boolean;
    count?: number;
}) => {
    const tr = useTranslate();
    const state = useExportImport();
    const [confirmOpen, setConfirmOpen] = useState(false);

    const startExport = () => {
        if (filtered) {
            setConfirmOpen(true);
        } else {
            state.doExport(domain, collect);
        }
    };

    return (
        <>
            <ExportMenu
                state={state}
                exportDisabled={count === 0}
                onExport={startExport}
                onImportFile={(file) => state.doImport(file, { domain })}
            />

            <Dialog open={confirmOpen} onClose={() => setConfirmOpen(false)}>
                <DialogTitle>{tr('export.confirm_title')}</DialogTitle>
                <DialogContent>
                    {count !== undefined && (
                        <Typography variant='body2' sx={{ mb: filtered ? 1 : 0 }}>
                            {tr('export.confirm_count', { n: count })}
                        </Typography>
                    )}
                    {filtered && (
                        <Typography variant='body2' color='warning.main'>
                            {tr('export.confirm_filtered')}
                        </Typography>
                    )}
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setConfirmOpen(false)}>
                        {tr('controls.cancel')}
                    </Button>
                    <Button
                        color='primary'
                        variant='contained'
                        onClick={() => {
                            setConfirmOpen(false);
                            state.doExport(domain, collect);
                        }}
                    >
                        {tr('controls.ok')}
                    </Button>
                </DialogActions>
            </Dialog>
        </>
    );
};
