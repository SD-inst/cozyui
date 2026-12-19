import { Add, Cancel, Check, Delete, Edit, Label } from '@mui/icons-material';
import {
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogTitle,
    IconButton,
    List,
    TextField,
    Typography,
} from '@mui/material';
import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useTranslate } from '../../i18n/I18nContext';
import { buildTagIndex } from '../../utils/tagIndex';
import { autoscrollSlotProps } from '../controls/utils';
import { SectionAccordion } from '../controls/SectionAccordion';
import { CustomTag, db } from '../history/db';

// Aliases are typed as one comma-separated line: the same shape the danbooru
// file uses, and the one that costs the least to edit.
const parseAlias = (text: string) =>
    [...new Set(text.split(',').map((a) => a.trim()).filter((a) => !!a))];

const makeTag = (name: string, alias: string): CustomTag => {
    const clean = name.trim();
    const aliases = parseAlias(alias);
    return {
        name: clean,
        alias: aliases,
        index: buildTagIndex(clean, aliases),
        updatedAt: Date.now(),
    };
};

/**
 * Write one tag, moving it out of the way of the name it is renamed from.
 * @param replaces the name the tag had before, when this is a rename
 * @returns whether the tag was written
 */
const useWriteTag = () => {
    const tr = useTranslate();
    return async (next: CustomTag, replaces?: string) => {
        if (!next.name) {
            return false;
        }
        const clash = await db.customTags.get(next.name);
        if (clash && clash.name !== replaces) {
            // Two tags of the same name would leave one of them unreachable,
            // the primary key being what the completion inserts.
            toast.error(tr('customTags.duplicate'));
            return false;
        }
        await db.transaction('rw', db.customTags, async () => {
            if (replaces && replaces !== next.name) {
                await db.customTags.delete(replaces);
            }
            await db.customTags.put(next);
        });
        return true;
    };
};

const TagRow = ({ tag }: { tag: CustomTag }) => {
    const tr = useTranslate();
    const writeTag = useWriteTag();
    const [editing, setEditing] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [name, setName] = useState(tag.name);
    const [alias, setAlias] = useState(tag.alias.join(', '));
    const startEditing = () => {
        setName(tag.name);
        setAlias(tag.alias.join(', '));
        setEditing(true);
    };
    const save = async () => {
        if (await writeTag(makeTag(name, alias), tag.name)) {
            setEditing(false);
        }
    };
    const remove = async () => {
        await db.customTags.delete(tag.name);
        setConfirmDelete(false);
    };
    // A tag may be a long phrase, so the field grows down with it; Enter saves
    // and Shift+Enter writes the line break, the way the chat does.
    const onKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            void save();
        }
    };
    return (
        <Box
            py={0.5}
            display='flex'
            gap={1}
            alignItems='center'
            flexWrap='wrap'
            sx={{ borderBottom: 1, borderColor: 'divider' }}
        >
            {editing ? (
                <>
                    <TextField
                        size='small'
                        autoFocus
                        multiline
                        maxRows={6}
                        label={tr('customTags.name')}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        onKeyDown={onKeyDown}
                        sx={{ flex: 3, minWidth: 200 }}
                    />
                    <TextField
                        size='small'
                        label={tr('customTags.alias')}
                        value={alias}
                        onChange={(e) => setAlias(e.target.value)}
                        onKeyDown={onKeyDown}
                        sx={{ flex: 1, minWidth: 120 }}
                    />
                    <IconButton
                        onClick={save}
                        disabled={!name.trim()}
                        aria-label={tr('customTags.save')}
                    >
                        <Check />
                    </IconButton>
                    <IconButton
                        onClick={() => setEditing(false)}
                        aria-label={tr('controls.cancel')}
                    >
                        <Cancel />
                    </IconButton>
                </>
            ) : (
                <>
                    {/* `flex-basis: 160px`, not `minWidth`: with wrapping on, a
                        row whose hypothetical size is the whole text would move
                        to the next line and leave the buttons behind. The text
                        wraps itself, however long or unbroken it is. */}
                    <Box
                        sx={{
                            flex: '1 1 160px',
                            minWidth: 0,
                            overflowWrap: 'anywhere',
                        }}
                    >
                        <Typography variant='body1'>{tag.name}</Typography>
                        {!!tag.alias.length && (
                            <Typography
                                variant='caption'
                                color='text.secondary'
                            >
                                {tag.alias.join(', ')}
                            </Typography>
                        )}
                    </Box>
                    <IconButton
                        onClick={startEditing}
                        aria-label={tr('customTags.edit')}
                    >
                        <Edit />
                    </IconButton>
                    <IconButton
                        onClick={() => setConfirmDelete(true)}
                        aria-label={tr('customTags.delete')}
                    >
                        <Delete />
                    </IconButton>
                    <Dialog
                        open={confirmDelete}
                        onClose={() => setConfirmDelete(false)}
                    >
                        <DialogTitle>
                            {tr('customTags.delete_confirm', {
                                name: tag.name,
                            })}
                        </DialogTitle>
                        <DialogActions>
                            <Button onClick={remove} color='error'>
                                {tr('controls.ok')}
                            </Button>
                            <Button onClick={() => setConfirmDelete(false)}>
                                {tr('controls.cancel')}
                            </Button>
                        </DialogActions>
                    </Dialog>
                </>
            )}
        </Box>
    );
};

/**
 * The tags of the user's own.
 *
 * The danbooru list says what is in a picture; these say what the user means —
 * a construction they type over and over into the chat before an LLM turns it
 * into a prompt. A tag is the phrase to insert plus the shortcuts that lead to
 * it, so `sss` offers `single static shot` and expanding it costs a keystroke.
 */
export const CustomTagsPanel = () => {
    const tr = useTranslate();
    const writeTag = useWriteTag();
    const [name, setName] = useState('');
    const [alias, setAlias] = useState('');
    const ref = useRef<HTMLElement>(null);
    const tags = useLiveQuery(
        () => db.customTags.orderBy('name').toArray(),
        [],
        [],
    );
    const add = async () => {
        if (await writeTag(makeTag(name, alias))) {
            setName('');
            setAlias('');
        }
    };
    // Enter saves and Shift+Enter writes the line break — the tag may be a
    // long phrase, and its field grows down with it.
    const onKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            void add();
        }
    };
    return (
        <SectionAccordion
            label='customTags.title'
            lazyContent
            slotProps={autoscrollSlotProps(ref)}
            detailsRef={ref}
            icon={<Label sx={{ mr: 1 }} />}
            summarySx={{
                '& .MuiAccordionSummary-content': { alignItems: 'center' },
            }}
            detailsSx={{ p: { xs: 1, md: 2 } }}
            sx={{ width: { xs: '100%', sm: '75%', md: '50%' } }}
        >
            <Typography variant='body2' color='text.secondary' sx={{ mb: 1 }}>
                {tr('customTags.hint')}
            </Typography>
            <Box display='flex' gap={1} alignItems='center' flexWrap='wrap'>
                <TextField
                    size='small'
                    multiline
                    maxRows={6}
                    label={tr('customTags.name')}
                    placeholder={tr('customTags.name_placeholder')}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={onKeyDown}
                    sx={{ flex: 3, minWidth: 200 }}
                />
                <TextField
                    size='small'
                    label={tr('customTags.alias')}
                    placeholder='sss'
                    value={alias}
                    onChange={(e) => setAlias(e.target.value)}
                    onKeyDown={onKeyDown}
                    sx={{ flex: 1, minWidth: 120 }}
                />
                <Button
                    variant='outlined'
                    startIcon={<Add />}
                    onClick={add}
                    disabled={!name.trim()}
                >
                    {tr('customTags.add')}
                </Button>
            </Box>
            <List sx={{ width: '100%', p: 0, mt: 1 }}>
                {!tags.length && (
                    <Typography variant='body1' align='center' sx={{ mb: 2 }}>
                        {tr('customTags.empty')}
                    </Typography>
                )}
                {tags.map((t) => (
                    <TagRow tag={t} key={t.name} />
                ))}
            </List>
        </SectionAccordion>
    );
};
