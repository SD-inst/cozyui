import { Add } from '@mui/icons-material';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
    Badge,
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    Stack,
    SxProps,
    Typography,
    useTheme,
} from '@mui/material';
import { Close, ContentCut, Delete, Refresh } from '@mui/icons-material';
import Lightbox from 'yet-another-react-lightbox';
import Video from 'yet-another-react-lightbox/plugins/video';
import { clone, omit } from 'lodash-es';
import React, {
    cloneElement,
    useCallback,
    PropsWithChildren,
    ReactNode,
    useEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import { Flipped, Flipper } from 'react-flip-toolkit';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import toast from 'react-hot-toast';
import { useApiURL } from '../../hooks/useApiURL';
import { useReuploadLost } from '../../hooks/useReuploadLost';
import { useBooleanSetting } from '../../hooks/useSetting';
import { settings } from '../../hooks/settings';
import { useIsCurrentTab, useTabName } from '../contexts/TabContext';
import { useTranslate } from '../../i18n/I18nContext';
import { roomForNewSlots } from '../../utils/arraySlots';
import { uploadInputFile } from '../../utils/uploadStore';
import { UploadType } from './UploadType';
import { ext, getAudioAcceptString } from './fileExts';
import { ArrayFileContext } from './ArrayFileContext';
import {
    CompactFileItem,
    THUMBNAIL_SIZE,
    AUDIO_ITEM_HEIGHT,
} from './CompactFileItem';
import { ArrayInputResetButton } from './ArrayInputResetButton';
import { DeleteArrayInputButton } from './DeleteArrayInputButton';
import { MoveArrayInputButton } from './MoveArrayInputButton';
import { FileUpload } from './FileUpload';
import { RefModCropDialog } from './RefModCropDialog';
import { ToggleInput } from './ToggleInput';
import { SortableList } from './SortableList';

import 'yet-another-react-lightbox/styles.css';

const CustomItemShell = ({
    id,
    index,
    onRemove,
    onOpenControls,
    children,
}: {
    id: string;
    index: number;
    onRemove: (i: number) => void;
    onOpenControls: (i: number) => void;
    children: ReactNode;
}) => {
    const theme = useTheme();
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({ id });

    const style: React.CSSProperties = {
        transform: CSS.Transform.toString(transform),
        transition: transition || undefined,
        opacity: isDragging ? 0.5 : undefined,
        position: 'relative',
    };

    return (
        <Box
            ref={setNodeRef}
            {...listeners}
            {...attributes}
            style={style}
            sx={{
                cursor: 'grab',
                '&:active': { cursor: 'grabbing' },
                '&:hover .remove-btn': {
                    opacity: 1,
                    pointerEvents: 'auto',
                },
            }}
        >
            {children}
            <IconButton
                className='remove-btn'
                size='small'
                sx={{
                    position: 'absolute',
                    top: 5,
                    right: 5,
                    width: 20,
                    height: 20,
                    p: 0,
                    bgcolor: 'rgba(0,0,0,0.6)',
                    color: 'white',
                    zIndex: 1,
                    opacity: 0,
                    pointerEvents: 'none',
                    transition: 'opacity 0.15s',
                    '&:hover': { bgcolor: 'rgba(200,0,0,0.8)' },
                }}
                onClick={(e) => {
                    e.stopPropagation();
                    onRemove(index);
                }}
            >
                <Close sx={{ fontSize: 12 }} />
            </IconButton>
            <Badge
                onClick={(e) => {
                    e.stopPropagation();
                    onOpenControls(index);
                }}
                badgeContent={index + 1}
                color='primary'
                sx={{
                    position: 'absolute',
                    top: 15,
                    left: 15,
                    cursor: 'pointer',
                    '&:hover': {
                        bgcolor: theme.palette.primary.dark,
                    },
                }}
            />
        </Box>
    );
};

const cloneChildren = ({
    children,
    name,
    min = 0,
    index,
    depth = 0,
    onSwap,
    onRemove,
}: {
    children: any;
    name: string;
    min?: number;
    index: number;
    depth?: number;
    onSwap: (a: number, b: number) => void;
    onRemove: (index: number) => void;
}) => {
    return React.Children.map(
        children,
        (child: ReactNode, childIndex: number): ReactNode => {
            if (!React.isValidElement(child)) {
                return child;
            }
            const props = {
                ...child.props,
                children: cloneChildren({
                    children: child.props.children,
                    name,
                    min,
                    index,
                    depth: depth + 1,
                    onSwap,
                    onRemove,
                }),
            };
            if (child.props.name) {
                props.name = `${name}.${index}.${child.props.name}`;
            }
            if (depth === 0 && childIndex === 0) {
                return (
                    <Box
                        display='flex'
                        gap={2}
                        width='100%'
                        alignItems='flex-start'
                        justifyContent='space-between'
                    >
                        <Box flex={1}>{cloneElement(child, props)}</Box>
                        <Stack
                            direction='column'
                            alignItems='center'
                            alignSelf='stretch'
                            spacing={0.5}
                        >
                            <Box alignSelf='flex-start'>
                                <DeleteArrayInputButton
                                    index={index}
                                    min={min}
                                    name={name}
                                    onRemove={onRemove}
                                />
                            </Box>
                            <Box flex={1} />
                            <Stack direction='column' spacing={0.5} pb={8}>
                                <MoveArrayInputButton
                                    index={index}
                                    name={name}
                                    direction='up'
                                    onSwap={onSwap}
                                />
                                <MoveArrayInputButton
                                    index={index}
                                    name={name}
                                    direction='down'
                                    onSwap={onSwap}
                                />
                            </Stack>
                            <Box flex={1} />
                        </Stack>
                    </Box>
                );
            }
            return cloneElement(child, props);
        },
    );
};

// Recursively remap `name` props on a control element (and any nested
// descendants) to the per-item array field, mirroring cloneChildren's name
// mapping. The compact-mode controls dialog renders children outside
// cloneChildren, so it must recurse itself; without this, controls wrapped in
// an intermediate element (e.g. a Box) keep their top-level names and mount as
// bogus top-level form fields.
const remapFieldNames = (
    child: ReactNode,
    name: string,
    index: number,
): ReactNode => {
    if (!React.isValidElement(child)) {
        return child;
    }
    const props = {
        ...child.props,
        children: React.Children.map(child.props.children, (c: ReactNode) =>
            remapFieldNames(c, name, index),
        ),
    };
    if (child.props.name) {
        props.name = `${name}.${index}.${child.props.name}`;
    }
    return React.cloneElement(child, props);
};

const getFileType = (filename?: string): UploadType => {
    if (!filename) {
        return UploadType.IMAGE;
    }
    for (const k of Object.keys(ext)) {
        if (ext[k].some((e) => filename.endsWith(e))) {
            return k as UploadType;
        }
    }
    return UploadType.IMAGE;
};

export const ArrayInput = ({
    label,
    name,
    newValue,
    keyField = 'image',
    min = 0,
    max = -1,
    listMode = false,
    receiverFieldName,
    receiverPlacement = 'append',
    targetFieldName,
    renderItem,
    onAddClick,
    onReplaceClick,
    renderPreview,
    highlightIndex,
    hideChatToggle = false,
    hideHeading = false,
    sx,
    ...props
}: {
    name: string;
    label?: string;
    newValue: any;
    keyField?: string;
    min?: number;
    max?: number;
    listMode?: boolean;
    receiverFieldName?: string;
    // Where a file arriving from another tab (useSendResult) is placed.
    // `append` is the first empty slot, or a new slot at the end;
    // `replace-first` overwrites the first slot and leaves the rows behind it
    // alone — for a tab whose first row is the picture it edits, where a
    // send-back is the next iteration of that picture, not an extra reference.
    receiverPlacement?: 'append' | 'replace-first';
    targetFieldName?: string;
    renderItem?: (item: any, index: number) => ReactNode;
    onAddClick?: () => void;
    onReplaceClick?: (index: number) => void;
    renderPreview?: (item: any, index: number) => ReactNode;
    highlightIndex?: number;
    // Tabs without a chat have no consumer for `skip_chat`; hide the toggle so
    // it doesn't clutter every item. The generation-side `skip` always stays.
    hideChatToggle?: boolean;
    // Drop the internal title row when the array is wrapped in an accordion
    // that already shows the label (the reset button stays).
    hideHeading?: boolean;
    // The array renders no margin of its own, so a tab that stacks another
    // control under it passes the gap here — otherwise the row of thumbnails
    // glues to whatever follows.
    sx?: SxProps;
} & PropsWithChildren) => {
    const tr = useTranslate();
    const theme = useTheme();
    const apiUrl = useApiURL();
    const { unregister, getValues, setValue } = useFormContext();
    const rawValue = useWatch({ name });
    // A cross-tab send (useSendResult) restores the receiver field as a bare
    // filename string; treat it as empty until the effect below wraps it into
    // a single entry, so the array-only code paths never see a non-array.
    const value = React.useMemo(
        () => (Array.isArray(rawValue) ? rawValue : []),
        [rawValue],
    );
    // The per-item content is read synchronously from `getValues` (not the
    // `useWatch` value above) so it is always in the same order as `fields`.
    // The watched value can lag one render behind `fields` after a `move`,
    // which would briefly show the old order for the rendered items.
    const rawItems = getValues(name);
    const items = (Array.isArray(rawItems) ? rawItems : []) as any[];
    const { fields, append, update, swap, remove, replace, move } =
        useFieldArray({ name });
    // Universal per-item toggles. Injected into the per-item children so every
    // item exposes a `skip` (generation) and a `skip_chat` (chat) field. They
    // flow through the same name-remapping as the tab-supplied children, so
    // they register as `name.<index>.skip` / `.skip_chat` in both the compact
    // dialog and list mode.
    const perItemToggles = [
        <ToggleInput key='skip' name='skip' label='skip' defaultValue={false} />,
        ...(hideChatToggle
            ? []
            : [
                  <ToggleInput
                      key='skip_chat'
                      name='skip_chat'
                      label='skip_chat'
                      defaultValue={false}
                  />,
              ]),
    ];
    const effectiveChildren = [
        ...React.Children.toArray(props.children),
        ...perItemToggles,
    ];
    useEffect(() => {
        if (rawValue === undefined || rawValue === null) {
            setValue(name, []);
        } else if (typeof rawValue === 'string') {
            // A cross-tab send (useSendResult) restores the receiver field as
            // a bare filename, clobbering the array. `fields` still holds the
            // previous entries (the array subject skips non-array values), so
            // rebuild the array from them and place the received file the way
            // the receiver effect does: first empty slot, else append, else
            // drop it with an overflow toast.
            const next = fields.map((f) => ({
                ...clone(newValue),
                ...omit(f as object, 'id'),
            }));
            if (receiverPlacement === 'replace-first') {
                // The first row is the one this tab edits, so the sent
                // picture takes that slot; the references behind it are what
                // the next iteration still wants to see.
                if (next.length) {
                    next[0] = { ...next[0], [keyField]: rawValue };
                } else {
                    next.push({ ...clone(newValue), [keyField]: rawValue });
                }
            } else {
                const idx = next.findIndex((e) => !e[keyField]);
                if (idx >= 0) {
                    next[idx] = { ...next[idx], [keyField]: rawValue };
                } else if (max === -1 || next.length < max) {
                    next.push({ ...clone(newValue), [keyField]: rawValue });
                } else {
                    toast.error(tr('toasts.array_overflow'));
                }
            }
            setValue(name, next);
        }
    }, [
        rawValue,
        name,
        setValue,
        keyField,
        newValue,
        fields,
        max,
        receiverPlacement,
        tr,
    ]);
    const prevFieldsLen = useRef(0);
    useEffect(() => {
        const prev = prevFieldsLen.current;
        prevFieldsLen.current = fields.length;
        const justAppended = fields.length > prev;
        // Only sync an emptied array while the watched value is genuinely an
        // array; a bare cross-tab-send string is normalized by the effect
        // above and must not be wiped here.
        if (
            !justAppended &&
            Array.isArray(rawValue) &&
            value.length === 0 &&
            fields.length > 0
        ) {
            replace([]);
            return;
        }
        // The floor is measured against `fields`, the count the field array and
        // the renderer agree on: the watched `value` lags it by a render, so
        // judging on `value.length` ran this loop again after the append had
        // landed and added a second empty slot. Only the deficit is appended —
        // an array sitting between 0 and `min` is topped up, not grown by `min`.
        if (min > 0 && fields.length < min) {
            for (let i = fields.length; i < min; i++) {
                append(clone(newValue));
            }
        }
    }, [
        append,
        min,
        newValue,
        rawValue,
        value.length,
        fields.length,
        replace,
    ]);

    const appendSlots = (entries: Record<string, any>[]): number => {
        const room = roomForNewSlots(value.length, max, entries.length);
        const toAppend = entries
            .slice(0, room)
            .map((e) => ({ ...clone(newValue), ...e }));
        if (toAppend.length) {
            append(toAppend);
        }
        return toAppend.length;
    };

    // Clear the whole array. Removing all fields leaves the count at 0; the
    // min-maintenance effect below re-appends up to `min`, so this respects the
    // same floor as the per-item remove buttons without extra bookkeeping.
    const handleReset = useCallback(() => {
        remove();
    }, [remove]);

    const receiverFieldValue = useWatch({
        name: receiverFieldName || '',
        disabled: !receiverFieldName || !targetFieldName,
    });
    useEffect(() => {
        if (!receiverFieldName || !receiverFieldValue || !targetFieldName) {
            return;
        }
        unregister(receiverFieldName);
        if (receiverPlacement === 'replace-first') {
            if (value.length) {
                update(0, {
                    ...value[0],
                    [targetFieldName]: receiverFieldValue,
                });
            } else {
                append({
                    ...clone(newValue),
                    [targetFieldName]: receiverFieldValue,
                });
            }
            return;
        }
        for (let index = 0; index < value.length; index++) {
            if (!value[index][targetFieldName]) {
                update(index, {
                    ...value[index],
                    [targetFieldName]: receiverFieldValue,
                });
                return;
            }
        }
        if (value.length < max || max === -1) {
            append({
                ...clone(newValue),
                [targetFieldName]: receiverFieldValue,
            });
        } else {
            toast.error(tr('toasts.array_overflow'));
        }
    }, [
        receiverFieldValue,
        receiverFieldName,
        receiverPlacement,
        targetFieldName,
        value,
        newValue,
        max,
        tr,
        unregister,
        append,
        update,
    ]);

    // Lightbox state
    const [lightboxOpen, setLightboxOpen] = useState(false);
    const [lightboxIndex, setLightboxIndex] = useState(0);

    // Controls dialog state
    const [controlsDialogIndex, setControlsDialogIndex] = useState<
        number | null
    >(null);

    // Crop/rotate dialog state: the item whose image the user wants to crop.
    // The dialog lists every IMAGE entry of the array (videos/audio are not
    // croppable) so the user can work through several at once.
    const [cropIndex, setCropIndex] = useState<number | null>(null);
    const letterbox = useBooleanSetting(settings.letterbox_crop) ?? false;
    const cropImages = useMemo(
        () =>
            (value as any[]).flatMap((e, i): Array<{ index: number; filename: string }> =>
                e?.[keyField] &&
                getFileType(e[keyField]) === UploadType.IMAGE
                    ? [{ index: i, filename: e[keyField] as string }]
                    : [],
            ),
        [value, keyField],
    );
    const canCropInControls =
        !renderItem &&
        controlsDialogIndex !== null &&
        !!((value as any[])[controlsDialogIndex]?.[keyField]) &&
        getFileType((value as any[])[controlsDialogIndex][keyField]) ===
            UploadType.IMAGE;

    // File-drag feedback (compact media arrays): the index of the slot the
    // dragged file is over (→ replace), or null (→ the container "adds").
    const [fileDragOverIndex, setFileDragOverIndex] = useState<number | null>(
        null,
    );
    const [isFileDragOver, setIsFileDragOver] = useState(false);
    const resetFileDrag = useCallback(() => {
        setFileDragOverIndex(null);
        setIsFileDragOver(false);
    }, []);

    // File input ref ("+")
    const fileInputRef = useRef<HTMLInputElement>(null);
    const tabName = useTabName();

    // Upload helper: put the file in ComfyUI's input folder and keep a local
    // copy under the name the server returned, so a cleared input folder can be
    // restored without the user picking the file again.
    const uploadFile = React.useCallback(
        async (file: File): Promise<string> =>
            (
                await uploadInputFile(file, apiUrl, {
                    tab: tabName,
                    field: name,
                })
            ).name,
        [apiUrl, tabName, name],
    );

    const handleCompactAdd = () => {
        if (fileInputRef.current) {
            fileInputRef.current.click();
        }
    };

    const handleCompactFileSelect = async (
        e: React.ChangeEvent<HTMLInputElement>,
    ) => {
        const files = e.target.files;
        try {
            // `appendFiles` decides how many of the picked files still fit.
            // Checking the cap per iteration would not: `value` is this
            // render's snapshot, so its length would sit still through every
            // awaited upload and a multi-file pick would walk past `max`.
            if (files?.length) {
                await appendFiles(Array.from(files));
            }
        } finally {
            if (fileInputRef.current) {
                fileInputRef.current.value = '';
            }
        }
    };

    const handleCompactReplace = async (index: number, file: File) => {
        try {
            const filename = await uploadFile(file);
            const current = getValues(name);
            update(index, { ...current[index], [keyField]: filename });
        } catch (err) {
            toast.error(tr('toasts.error_uploading', { err: err }));
        }
    };

    // Media arrays (compact thumbnails, not mod pickers, not list mode) support
    // dropping new files onto the array and pasting from the clipboard to append
    // them — mirroring the FileUpload dropzone + paste the compact layout
    // replaced.
    const isCurrentTab = useIsCurrentTab();
    const acceptsMedia = !listMode && !renderItem;

    // The FileUpload child declares the media kind each slot accepts. Compact
    // mode ignores the FileUpload dropzone, so drop/paste route media only to
    // slots whose declared `type` matches — a video only ever lands in a video
    // slot, an image only in an image slot. Mod arrays (renderItem) never take
    // file drops.
    const uploadType = useMemo(() => {
        for (const c of React.Children.toArray(props.children)) {
            if (React.isValidElement(c) && c.type === FileUpload) {
                return (c.props as { type?: UploadType }).type;
            }
        }
        return undefined;
    }, [props.children]);

    const keyFieldAccept = useMemo<UploadType[]>(() => {
        if (keyField === 'audio') {
            return [UploadType.AUDIO];
        }
        if (keyField === 'video') {
            return [UploadType.VIDEO];
        }
        return [UploadType.IMAGE, UploadType.VIDEO];
    }, [keyField]);

    // Strict slot accept: the FileUpload child's declared `type` (image/video/
    // audio) decides which media this slot takes, so a dropped or pasted video
    // only ever lands in a video slot (and an image only in an image slot).
    // Falls back to the keyField-derived accept when there is no FileUpload
    // child.
    const acceptedTypes = useMemo<UploadType[]>(() => {
        if (uploadType) {
            switch (uploadType) {
                case UploadType.IMAGE:
                    return [UploadType.IMAGE];
                case UploadType.VIDEO:
                    return [UploadType.VIDEO];
                case UploadType.AUDIO:
                    return [UploadType.AUDIO];
                case UploadType.IMAGEORVIDEO:
                    return [UploadType.IMAGE, UploadType.VIDEO];
                default:
                    return keyFieldAccept;
            }
        }
        return keyFieldAccept;
    }, [uploadType, keyFieldAccept]);

    const isAcceptedFile = useCallback(
        (file: File): boolean =>
            acceptedTypes.includes(getFileType(file.name)),
        [acceptedTypes],
    );

    const appendFiles = useCallback(
        async (files: File[]): Promise<number> => {
            const room = roomForNewSlots(value.length, max, files.length);
            const toUpload = files.slice(0, room);
            if (toUpload.length < files.length) {
                toast.error(tr('toasts.array_overflow'));
            }
            try {
                for (const file of toUpload) {
                    const filename = await uploadFile(file);
                    append({ ...clone(newValue), [keyField]: filename });
                }
            } catch (err) {
                toast.error(tr('toasts.error_uploading', { err: err }));
            }
            return toUpload.length;
        },
        [value.length, max, keyField, newValue, uploadFile, append, tr],
    );

    const handleContainerDrop = useCallback(
        async (e: React.DragEvent) => {
            // Always preventDefault so the browser never navigates to a dropped
            // file (e.g. opening an image dropped on a ref-mods picker).
            e.preventDefault();
            if (!acceptsMedia) {
                return;
            }
            resetFileDrag();
            const dt = e.dataTransfer;
            if (!dt) {
                return;
            }
            // A dropped folder isn't a usable media file; without this check the
            // folder itself gets uploaded and ends up as a blank thumbnail.
            if (
                Array.from(dt.items).some(
                    (it) => it.webkitGetAsEntry()?.isDirectory,
                )
            ) {
                toast.error(tr('toasts.folders_not_supported'));
                return;
            }
            const files = dt.files;
            if (!files || !files.length) {
                return;
            }
            const accepted = Array.from(files).filter(isAcceptedFile);
            if (accepted.length) {
                await appendFiles(accepted);
            }
        },
        [isAcceptedFile, appendFiles, resetFileDrag, acceptsMedia, tr],
    );

    // Feedback state for file drags: entering/leaving the array shows the "add"
    // highlight; entering/leaving a slot shows which one would be replaced.
    // Handlers are stable so the memoized CompactFileItem skips re-render.
    // All four are attached even to non-media arrays (mod pickers, list mode) —
    // the handlers guard on `acceptsMedia`, but the `preventDefault()` in
    // `handleContainerDrop`/`handleContainerDragOver` must always run so the
    // browser never opens a dropped file instead of the app.
    const handleContainerDragEnter = useCallback(
        (e: React.DragEvent) => {
            if (acceptsMedia && e.dataTransfer?.types?.includes('Files')) {
                setIsFileDragOver(true);
            }
        },
        [acceptsMedia],
    );
    const handleContainerDragOver = useCallback(
        (e: React.DragEvent) => {
            // Always preventDefault so the browser treats the array as a drop
            // target and never navigates to a dropped file. Only track the
            // "add" highlight for media arrays.
            e.preventDefault();
            if (acceptsMedia && e.dataTransfer?.types?.includes('Files')) {
                setIsFileDragOver(true);
            }
        },
        [acceptsMedia],
    );
    const handleContainerDragLeave = useCallback(
        (e: React.DragEvent) => {
            if (!acceptsMedia) {
                return;
            }
            if (
                (e.currentTarget as HTMLElement).contains(
                    e.relatedTarget as Node,
                )
            ) {
                return;
            }
            resetFileDrag();
        },
        [acceptsMedia, resetFileDrag],
    );
    const handleItemDragEnter = useCallback(
        (index: number) => setFileDragOverIndex(index),
        [],
    );
    const handleItemDragLeave = useCallback(
        (index: number) =>
            setFileDragOverIndex((prev) => (prev === index ? null : prev)),
        [],
    );

    const handlePaste = useCallback(
        (e: ClipboardEvent) => {
            const items = e.clipboardData?.items;
            if (!items) {
                return;
            }
            const files: File[] = [];
            for (let i = 0; i < items.length; i++) {
                const item = items[i];
                if (item.kind !== 'file') {
                    continue;
                }
                const file = item.getAsFile();
                if (!file) {
                    continue;
                }
                // Clipboard images arrive with an empty name; give them a real
                // extension so ComfyUI's upload handler can classify the type.
                if (!file.name) {
                    const extName = file.type.split('/')[1] || 'png';
                    const named = new File(
                        [file],
                        'pasted_' + new Date().getTime() + '.' + extName,
                        { type: file.type },
                    );
                    if (isAcceptedFile(named)) {
                        files.push(named);
                    }
                } else if (isAcceptedFile(file)) {
                    files.push(file);
                }
            }
            if (files.length) {
                appendFiles(files);
            }
        },
        [isAcceptedFile, appendFiles],
    );

    useEffect(() => {
        if (isCurrentTab && acceptsMedia) {
            document.addEventListener('paste', handlePaste);
        }
        return () => document.removeEventListener('paste', handlePaste);
    }, [isCurrentTab, acceptsMedia, handlePaste]);

    const handleMove = useCallback(
        (oldIndex: number, newIndex: number) => {
            // `move` reorders both the values and the per-item field ids in
            // place, so the stable `field.id` React keys survive the reorder.
            // A raw `setValue(arrayMove(...))` would emit the array subject
            // and regenerate every id, remounting all items (flicker).
            move(oldIndex, newIndex);
        },
        [move],
    );

    const handleUploadLost = useReuploadLost(
        (index: number) => {
            const filename = (getValues(name) as any[])?.[index]?.[keyField];
            return typeof filename === 'string' ? filename : undefined;
        },
        () => {},
        async (file, _filename, index) => {
            const filename = await uploadFile(file);
            const current = getValues(name);
            update(index, { ...current[index], [keyField]: filename });
        },
    );

    // Compact mode rendering
    if (!listMode) {
        const slides: any[] = [];
        const validIndices: number[] = [];
        (value as any[]).forEach((item, i) => {
            const filename = item?.[keyField];
            if (!filename) {
                return;
            }
            const ft = getFileType(filename);
            if (ft === UploadType.AUDIO) {
                return;
            }
            const url =
                apiUrl +
                '/api/view?subfolder=&type=input&filename=' +
                encodeURIComponent(filename);
            if (ft === UploadType.VIDEO) {
                slides.push({
                    type: 'video',
                    sources: [{ src: url }],
                    autoPlay: true,
                });
            } else {
                slides.push({ src: url });
            }
            validIndices.push(i);
        });

        // Render non-file children per item (skip first child = FileUpload);
        // effectiveChildren appends the universal skip/skip_chat toggles.
        const childrenArray = effectiveChildren;

        return (
            <Box sx={sx} display='flex' flexDirection='column' gap={1}>
                {/* The row is only there when it holds something: with
                    `hideHeading` and the array at its minimum, ArrayInputResetButton
                    hides itself and an empty row would just push the grid down.
                    The button carries `ml: auto` rather than relying on
                    `space-between`, because with no heading it is the row's only
                    child and would otherwise sit at the left, right under the
                    number badge of the first compact item. */}
                {(!hideHeading || value.length > min) && (
                    <Box
                        display='flex'
                        alignItems='center'
                        justifyContent='space-between'
                        gap={1}
                    >
                        {!hideHeading && (
                            <Typography variant='body1'>
                                {label ? tr(label) : tr('controls.' + name)}
                            </Typography>
                        )}
                        <ArrayInputResetButton
                            name={name}
                            min={min}
                            onReset={handleReset}
                            sx={{ ml: 'auto' }}
                        />
                    </Box>
                )}
                <SortableList
                    items={fields}
                    onMove={handleMove}
                    containerProps={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 0.5,
                        alignItems: 'center',
                        position: 'relative',
                        onDrop: handleContainerDrop,
                        onDragOver: handleContainerDragOver,
                        onDragEnter: handleContainerDragEnter,
                        onDragLeave: handleContainerDragLeave,
                    }}
                    trailing={
                        <>
                            {(value.length < max || max === -1) &&
                                isFileDragOver &&
                                fileDragOverIndex === null && (
                                    <Box
                                        sx={{
                                            position: 'absolute',
                                            inset: 0,
                                            borderRadius: 2,
                                            border: `2px dashed ${
                                                theme.palette.primary.main
                                            }`,
                                            pointerEvents: 'none',
                                            zIndex: 1,
                                            display: 'flex',
                                            alignItems: 'flex-end',
                                            justifyContent: 'center',
                                            pb: 0.5,
                                        }}
                                    >
                                        <Typography
                                            variant='caption'
                                            sx={{
                                                color:
                                                    theme.palette.primary.main,
                                                fontWeight: 600,
                                            }}
                                        >
                                            {tr('controls.drop_to_add')}
                                        </Typography>
                                    </Box>
                                )}
                            {(value.length < max || max === -1) && (
                                <Box
                                    onClick={onAddClick || handleCompactAdd}
                                    sx={{
                                        width:
                                            keyField === 'audio'
                                                ? 300
                                                : THUMBNAIL_SIZE,
                                        height:
                                            keyField === 'audio'
                                                ? AUDIO_ITEM_HEIGHT
                                                : THUMBNAIL_SIZE,
                                        borderRadius: 1,
                                        border: `1px dashed ${
                                            theme.palette.grey[400]
                                        }`,
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        cursor: 'pointer',
                                        color: theme.palette.grey[500],
                                        '&:hover': {
                                            borderColor:
                                                theme.palette.primary.main,
                                            color: theme.palette.primary.main,
                                        },
                                    }}
                                >
                                    <Add fontSize='small' />
                                </Box>
                            )}
                        </>
                    }
                >
                    {(field, index) =>
                        renderItem ? (
                            <CustomItemShell
                                id={field.id}
                                index={index}
                                onRemove={(i) => {
                                    if (items.length <= min) return;
                                    remove(i);
                                }}
                                onOpenControls={(i) => setControlsDialogIndex(i)}
                            >
                                {renderItem(items[index], index)}
                            </CustomItemShell>
                        ) : (
                            <CompactFileItem
                                id={field.id}
                                index={index}
                                filename={items[index]?.[keyField]}
                                onRemove={(i) => {
                                    if (items.length <= min) return;
                                    remove(i);
                                }}
                                onReplace={handleCompactReplace}
                                lightboxOpen={(i) => {
                                    const idx = validIndices.indexOf(i);
                                    if (idx >= 0) {
                                        setLightboxIndex(idx);
                                        setLightboxOpen(true);
                                    }
                                }}
                                onOpenControls={(i) => setControlsDialogIndex(i)}
                                onUploadLost={handleUploadLost}
                                isReplaceTarget={fileDragOverIndex === index}
                                onItemDragEnter={handleItemDragEnter}
                                onItemDragLeave={handleItemDragLeave}
                                onItemDrop={resetFileDrag}
                                isHighlighted={highlightIndex === index}
                                isSkipped={items[index]?.skip}
                            />
                        )
                    }
                </SortableList>
                {/* Controls dialog for per-item extra controls */}
                <Dialog
                    open={controlsDialogIndex !== null}
                    onClose={() => setControlsDialogIndex(null)}
                    maxWidth='sm'
                >
                    <DialogTitle>
                        {(label ? tr(label) : tr('controls.' + name)) +
                            ' — ' +
                            (controlsDialogIndex! + 1)}
                    </DialogTitle>
                    <DialogContent>
                        {controlsDialogIndex !== null &&
                            (renderPreview ? (
                                renderPreview(
                                    (value as any[])[controlsDialogIndex],
                                    controlsDialogIndex,
                                )
                            ) : (() => {
                                const file = (value as any[])[
                                    controlsDialogIndex!
                                ]?.[keyField];
                                if (!file) {
                                    return null;
                                }
                                const ft = getFileType(file);
                                const url =
                                    apiUrl +
                                    '/api/view?subfolder=&type=input&filename=' +
                                    encodeURIComponent(file);
                                if (ft === UploadType.AUDIO) {
                                    return (
                                        <audio
                                            src={url}
                                            controls
                                            style={{
                                                width: '100%',
                                                marginBottom: 16,
                                            }}
                                        />
                                    );
                                }
                                if (ft === UploadType.VIDEO) {
                                    return (
                                        <video
                                            src={url}
                                            muted
                                            playsInline
                                            preload='auto'
                                            style={{
                                                maxWidth: 200,
                                                maxHeight: 200,
                                                objectFit: 'contain',
                                                borderRadius: 4,
                                                marginBottom: 16,
                                            }}
                                        />
                                    );
                                }
                                return (
                                    <img
                                        src={url}
                                        alt=''
                                        style={{
                                            maxWidth: 200,
                                            maxHeight: 200,
                                            objectFit: 'contain',
                                            borderRadius: 4,
                                            marginBottom: 16,
                                        }}
                                    />
                                );
                            })())}
                        <Box
                            component='form'
                            // A real form, for the `& > *` spacing only. Without
                            // this guard, Enter in a dialog field is an implicit
                            // submission — and a dialog holding a single text
                            // field (a character name, say) is exactly the case
                            // the spec says to submit: the browser reloads the
                            // page with the field in the query string.
                            onSubmit={(e) => e.preventDefault()}
                            sx={{
                                width: '100%',
                                '& > *': { mb: 2 },
                            }}
                        >
                            {controlsDialogIndex !== null &&
                                (renderItem ? childrenArray : childrenArray.slice(1)).map((child, ci) => {
                                    if (!React.isValidElement(child)) {
                                        return child;
                                    }
                                    return (
                                        <Box key={ci}>
                                            {remapFieldNames(
                                                child,
                                                name,
                                                controlsDialogIndex,
                                            )}
                                        </Box>
                                    );
                                })}
                        </Box>
                    </DialogContent>
                    <DialogActions sx={{ flexWrap: 'wrap' }}>
                        <Button
                            color='error'
                            startIcon={<Delete />}
                            onClick={() => {
                                if (
                                    controlsDialogIndex !== null &&
                                    value.length > min
                                ) {
                                    remove(controlsDialogIndex);
                                    setControlsDialogIndex(null);
                                }
                            }}
                            disabled={
                                controlsDialogIndex !== null &&
                                value.length <= min
                            }
                        >
                            {tr('controls.remove')}
                        </Button>
                        {canCropInControls && (
                            <Button
                                startIcon={<ContentCut />}
                                onClick={() => setCropIndex(controlsDialogIndex)}
                            >
                                {tr('controls.crop')}
                            </Button>
                        )}
                        <Button
                            startIcon={<Refresh />}
                            onClick={() => {
                                if (controlsDialogIndex === null) return;
                                if (onReplaceClick) {
                                    onReplaceClick(controlsDialogIndex);
                                    setControlsDialogIndex(null);
                                } else {
                                    const input = document.createElement('input');
                                    input.type = 'file';
                                    input.accept =
                                        keyField === 'audio'
                                            ? getAudioAcceptString()
                                            : keyField === 'video'
                                              ? 'video/*'
                                              : 'image/*,video/*';
                                    input.onchange = () => {
                                        if (
                                            input.files?.[0] &&
                                            controlsDialogIndex !== null
                                        ) {
                                            handleCompactReplace(
                                                controlsDialogIndex,
                                                input.files[0],
                                            );
                                            setControlsDialogIndex(null);
                                        }
                                    };
                                    input.click();
                                }
                            }}
                        >
                            {tr('controls.replace')}
                        </Button>
                        <Button
                            startIcon={<Close />}
                            onClick={() => setControlsDialogIndex(null)}
                        >
                            {tr('controls.close')}
                        </Button>
                    </DialogActions>
                </Dialog>
                {/* Crop/rotate dialog for image items */}
                <RefModCropDialog
                    open={cropIndex !== null}
                    onClose={() => setCropIndex(null)}
                    images={cropImages}
                    letterbox={letterbox}
                    title={tr('controls.crop')}
                    initialIndex={cropImages.findIndex(
                        (c) => c.index === cropIndex,
                    )}
                    backupField={(i) => `${name}.${i}.${keyField}`}
                    onCropSlot={(slotIndex, newFilename) => {
                        const current = getValues(name);
                        update(slotIndex, {
                            ...current[slotIndex],
                            [keyField]: newFilename,
                        });
                    }}
                />
                <input
                    ref={fileInputRef}
                    type='file'
                    multiple
                    style={{ display: 'none' }}
                    onChange={handleCompactFileSelect}
                    accept={
                        keyField === 'audio'
                            ? getAudioAcceptString()
                            : keyField === 'video'
                              ? 'video/*'
                              : 'image/*,video/*'
                    }
                />
                <Lightbox
                    open={lightboxOpen}
                    close={() => setLightboxOpen(false)}
                    slides={slides}
                    plugins={[Video]}
                    index={lightboxIndex}
                />
            </Box>
        );
    }

    // List mode rendering
    return (
        <Box
            sx={sx}
            display='flex'
            flexDirection='column'
            alignItems='center'
            gap={2}
        >
            <Box
                width='100%'
                display='flex'
                alignItems='center'
                justifyContent='space-between'
                gap={1}
            >
                {!hideHeading && (
                    <Typography variant='body1'>
                        {label ? tr(label) : tr('controls.' + name)}
                    </Typography>
                )}
                <ArrayInputResetButton
                    name={name}
                    min={min}
                    onReset={handleReset}
                    sx={{ ml: 'auto' }}
                />
            </Box>
            <Box width='100%'>
                <Flipper flipKey={fields.map((f: any) => f.id).join(',')}>
                    {fields.map((field: any, index: number) => (
                        <Flipped flipId={field.id} key={field.id}>
                            <Box
                                display='flex'
                                flexDirection='column'
                                gap={1}
                                width='100%'
                                className='array-input-item'
                            >
                                <Typography variant='body2' align='center'>
                                    {index + 1}
                                </Typography>
                                <ArrayFileContext.Provider
                                    value={{
                                        name,
                                        index,
                                        max,
                                        appendSlots,
                                    }}
                                >
                                    {cloneChildren({
                                        children: effectiveChildren,
                                        name,
                                        index,
                                        min,
                                        onSwap: swap,
                                        onRemove: remove,
                                    })}
                                </ArrayFileContext.Provider>
                            </Box>
                        </Flipped>
                    ))}
                </Flipper>
            </Box>
            {(value.length < max || max === -1) && (
                <Button
                    onClick={() => {
                        append(clone(newValue));
                    }}
                >
                    <Add />
                </Button>
            )}
        </Box>
    );
};
