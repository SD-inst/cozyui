import {
    Button,
    Checkbox,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    List,
    ListItemButton,
    ListItemIcon,
    ListItemText,
} from '@mui/material';
import { useState } from 'react';
import { useTranslate } from '../../i18n/I18nContext';
import { Domain } from '../../utils/export/format';

export type DomainOption = { domain: Domain; count?: number };

// The list of domains behind both the export and the import dialog: a checkbox
// per domain and the usual "select everything" button, which unchecks the lot
// when everything already is. The caller decides what the domains mean — what
// to put in an archive, or which parts of one to write back.
export const DomainPicker = ({
    title,
    hint,
    options,
    initial,
    confirmLabel,
    onConfirm,
    onClose,
}: {
    title: string;
    hint?: string;
    options: DomainOption[];
    initial: Domain[];
    confirmLabel: string;
    onConfirm: (selected: Domain[]) => void;
    onClose: () => void;
}) => {
    const tr = useTranslate();
    const [chosen, setChosen] = useState<Set<Domain>>(() => new Set(initial));
    const all = chosen.size === options.length;

    const toggle = (domain: Domain) =>
        setChosen((prev) => {
            const next = new Set(prev);
            if (next.has(domain)) {
                next.delete(domain);
            } else {
                next.add(domain);
            }
            return next;
        });

    return (
        // Above the progress shade (1400): when this asks which domains of an
        // archive to import, the import is already running and shaded.
        <Dialog open onClose={onClose} sx={{ zIndex: 1500 }}>
            <DialogTitle>{title}</DialogTitle>
            <DialogContent>
                {hint && <DialogContentText>{hint}</DialogContentText>}
                <List dense>
                    {options.map(({ domain, count }) => (
                        <ListItemButton
                            key={domain}
                            role='checkbox'
                            aria-checked={chosen.has(domain)}
                            aria-label={tr(`export.domain_${domain}`)}
                            onClick={() => toggle(domain)}
                        >
                            <ListItemIcon sx={{ minWidth: 36 }}>
                                <Checkbox
                                    edge='start'
                                    // The row is the control; the box only
                                    // shows its state, so it must not answer to
                                    // the click or to a role of its own.
                                    aria-hidden
                                    tabIndex={-1}
                                    disableRipple
                                    checked={chosen.has(domain)}
                                />
                            </ListItemIcon>
                            <ListItemText
                                primary={tr(`export.domain_${domain}`)}
                                secondary={count === undefined ? undefined : `${count}`}
                            />
                        </ListItemButton>
                    ))}
                </List>
            </DialogContent>
            <DialogActions>
                <Button
                    sx={{ mr: 'auto' }}
                    onClick={() =>
                        setChosen(all ? new Set() : new Set(options.map((o) => o.domain)))
                    }
                >
                    {tr(all ? 'export.unselect_all' : 'export.select_all')}
                </Button>
                <Button onClick={onClose}>{tr('controls.cancel')}</Button>
                <Button
                    color='primary'
                    variant='contained'
                    disabled={!chosen.size}
                    onClick={() => onConfirm(options.map((o) => o.domain).filter((d) => chosen.has(d)))}
                >
                    {confirmLabel}
                </Button>
            </DialogActions>
        </Dialog>
    );
};
