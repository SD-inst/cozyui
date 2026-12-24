import { Delete, History } from '@mui/icons-material';
import {
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    Menu,
    MenuItem,
    Typography,
} from '@mui/material';
import { useState } from 'react';

import { ChatHistoryItem } from '../../hooks/useChatHistory';
import { useTranslate } from '../../i18n/I18nContext';

const buttonSx = {
    minWidth: { xs: 100, sm: 120 },
    px: { xs: 2, sm: 3 },
    gap: 0.5,
};

/**
 * The dropdown of dialogs this chat section has filed away.
 *
 * A row is a dialog the user could lose, so it is listed by what it says, not
 * by an id; the timestamp is what tells two dialogs of one subject apart.
 * Taking a row is the operation the menu exists for and needs no confirmation,
 * because nothing is lost: whatever is on screen goes into the list in its
 * place. Deleting is the one destructive thing here, so it asks.
 */
export const ChatHistoryMenu = ({
    entries,
    onTake,
    onRemove,
}: {
    entries: ChatHistoryItem[];
    /** Put the dialog in the chat and take it out of the list. */
    onTake: (item: ChatHistoryItem) => void;
    /** Throw one dialog away for good. */
    onRemove: (id: number) => void;
}) => {
    const tr = useTranslate();
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const [pending, setPending] = useState<ChatHistoryItem | null>(null);
    const label = tr('controls.chat_history');

    return (
        <>
            <Button
                onClick={(e) => setAnchor(e.currentTarget)}
                variant='outlined'
                size='medium'
                color='info'
                startIcon={<History />}
                aria-label={label}
                sx={buttonSx}
            >
                {label}
            </Button>
            <Menu
                open={!!anchor}
                anchorEl={anchor}
                onClose={() => setAnchor(null)}
                slotProps={{
                    paper: { sx: { minWidth: 280, maxWidth: 420 } },
                }}
            >
                {entries.length === 0 && (
                    <MenuItem disabled>
                        {tr('controls.chat_history_empty')}
                    </MenuItem>
                )}
                {entries.map((item) => (
                    <MenuItem
                        key={item.id}
                        onClick={() => {
                            setAnchor(null);
                            onTake(item);
                        }}
                    >
                        <Box
                            sx={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 1,
                                width: '100%',
                            }}
                        >
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                <Typography variant='body2' noWrap>
                                    {item.preview ||
                                        tr('controls.chat_history_untitled')}
                                </Typography>
                                <Typography
                                    variant='caption'
                                    color='text.secondary'
                                >
                                    {new Date(
                                        item.timestamp,
                                    ).toLocaleString()}
                                </Typography>
                            </Box>
                            <IconButton
                                size='small'
                                aria-label={tr('controls.chat_history_delete')}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setPending(item);
                                }}
                            >
                                <Delete fontSize='small' />
                            </IconButton>
                        </Box>
                    </MenuItem>
                ))}
            </Menu>
            <Dialog
                open={!!pending}
                onClose={() => setPending(null)}
                aria-label={tr('controls.chat_history_delete_title')}
                role='dialog'
                aria-modal='true'
            >
                <DialogTitle>
                    {tr('controls.chat_history_delete_title')}
                </DialogTitle>
                <DialogContent>
                    {tr('controls.chat_history_delete_confirm')}
                </DialogContent>
                <DialogActions>
                    <Button
                        onClick={() => {
                            if (pending) {
                                onRemove(pending.id);
                            }
                            setPending(null);
                        }}
                        aria-label={tr('controls.ok')}
                    >
                        {tr('controls.ok')}
                    </Button>
                    <Button
                        onClick={() => setPending(null)}
                        aria-label={tr('controls.cancel')}
                    >
                        {tr('controls.cancel')}
                    </Button>
                </DialogActions>
            </Dialog>
        </>
    );
};
