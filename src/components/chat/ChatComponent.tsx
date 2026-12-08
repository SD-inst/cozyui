import {
    Cancel,
    ClearAll,
    EditNote,
    ExpandMore,
    Person,
    Send,
} from '@mui/icons-material';
import {
    Accordion,
    AccordionDetails,
    AccordionSummary,
    Box,
    Button,
    ButtonGroup,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    SxProps,
    TextField,
    Typography,
} from '@mui/material';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { FormProvider, useForm, useFormContext } from 'react-hook-form';
import { lazyPromptType } from '../../utils/lazyPrompt';
import { settings } from '../../hooks/settings';
import { useCurrentTab } from '../../hooks/useCurrentTab';
import { useMultiSetting } from '../../hooks/useSetting';
import { useTagCompletion } from '../../hooks/useTagCompletion';
import { useImageURLs, useModThumbURLs } from '../../hooks/useImageURL';
import { useRefModMeta } from '../../hooks/useRefMods';
import { ImagePart, MediaRef, useOpenAIChat } from '../../hooks/useOpenAIChat';
import { useTranslate } from '../../i18n/I18nContext';
import { useLLMConfig } from '../../hooks/useLLMConfig';
import { WorkflowTabsContext } from '../contexts/WorkflowTabsContext';
import { TagSuggestion } from '../controls/TagSuggestion';
import { ext } from '../controls/fileExts';
import { UploadType } from '../controls/UploadType';
import { BouncingTextIndicator } from './BouncingTextIndicator';
import { ChatMessage } from './ChatMessage';

const isVideo = (filename?: string): boolean => {
    if (!filename) return false;
    return ext[UploadType.VIDEO].some((ext) =>
        filename.toLowerCase().endsWith(ext),
    );
};

const isAudio = (filename?: string): boolean => {
    if (!filename) return false;
    return ext[UploadType.AUDIO].some((ext) =>
        filename.toLowerCase().endsWith(ext),
    );
};

const buttonSx = {
    minWidth: { xs: 100, sm: 120 },
    px: { xs: 2, sm: 3 },
    gap: 0.5,
};

export type mediaFieldType = {
    name: string;
    kind: 'image' | 'video' | 'audio';
    itemField?: string;
    /** When set, the item's id is a modId — resolve thumbnail from IndexedDB */
    idbMod?: boolean;
};

export type chatModeType = {
    id: string;
    label: string;
    /** Imported when this mode starts a generation — see `lazyPromptType`. */
    systemPrompt: lazyPromptType;
    /** Build the first user message (e.g. inject the current field values). */
    transformFirstMessage?: (text: string) => string;
    /** Recover the user's raw text from a transformed first message. */
    extractText?: (content: string) => string;
};

export const ChatComponent = ({
    promptFieldName = 'prompt',
    mediaFields,
    systemPrompt,
    transformFirstMessage,
    transformAssistantMessage,
    buildRefineMessage,
    sx,
    modes,
    defaultMode,
}: {
    promptFieldName?: string;
    mediaFields?: mediaFieldType[];
    /** The system prompt, imported when a generation starts — see `lazyPromptType`. */
    systemPrompt?: lazyPromptType;
    transformFirstMessage?: (text: string) => string;
    /** Rewrite an assistant message before it is written to the prompt field (e.g. compile a draft). May be async. */
    transformAssistantMessage?: (text: string) => string | Promise<string>;
    /** Build the refine message from the current prompt (e.g. inject canvas size). */
    buildRefineMessage?: (promptText: string) => string;
    sx?: SxProps;
    /** When present, the chat shows a mode selector and uses the selected mode. */
    modes?: chatModeType[];
    defaultMode?: string;
}) => {
    const tr = useTranslate();
    const llmConfig = useLLMConfig();

    const form = useForm({
        defaultValues: {
            input: '',
        },
    });
    const { setValue, watch } = useFormContext();
    const input = form.watch('input');
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const messagesBoxRef = useRef<HTMLDivElement>(null);
    const lastMsgCount = useRef(0);
    const inputRef = useRef<HTMLInputElement>(null);
    const [isExpanded, setIsExpanded] = useState(false);
    const [refineDialogOpen, setRefineDialogOpen] = useState(false);
    const hasModes = !!modes?.length;
    const [mode, setMode] = useState(defaultMode ?? modes?.[0]?.id ?? '');
    const currentMode = hasModes
        ? modes!.find((m) => m.id === mode) ?? modes![0]
        : undefined;
    // Which prompt to use is decided here; importing it is left to the chat
    // hook, which does so when a generation starts.
    const systemPromptLoader = hasModes
        ? currentMode?.systemPrompt
        : systemPrompt;
    const effectiveTransform =
        currentMode?.transformFirstMessage ?? transformFirstMessage;
    const allMediaFields = mediaFields ?? [];
    const mediaNames = allMediaFields.map((f) => f.name);
    const mediaValues = (mediaNames.length ? watch(mediaNames) : []) as any[];
    const rawItems = mediaValues.flatMap((value: any, idx: number) => {
        const field = allMediaFields[idx];
        if (!field) {
            return [];
        }
        if (
            (field.kind === 'video' && !llmConfig?.supportsVideo) ||
            (field.kind === 'audio' && !llmConfig?.supportsAudio)
        ) {
            return [];
        }
        // Array items carry a universal `skip_chat` flag; drop them so the
        // asset is never attached to the first message (single-value fields
        // are strings without the flag, so they pass through unchanged).
        const entries = (Array.isArray(value) ? value : [value]).filter(
            (entry: any) => !entry?.skip_chat,
        );
        const filenames = entries.map((entry: any) =>
            field.itemField ? entry?.[field.itemField] : entry,
        );
        return filenames
            .filter(
                (filename: any) =>
                    typeof filename === 'string' &&
                    filename.length > 0 &&
                    !(
                        field.kind === 'image' &&
                        (isVideo(filename) || isAudio(filename))
                    ),
            )
            .map((filename: string) => ({
                filename,
                kind: field.kind,
                idbMod: !!field.idbMod,
            }));
    });
    // Drop audio-only ref mods: their thumbnail exists for the user, not the
    // model, so it is never sent to the chat.
    const rawModIds = rawItems.map((m) => (m.idbMod ? m.filename : undefined));
    const refModMeta = useRefModMeta(rawModIds);
    const mediaItems = rawItems.filter((m) => {
        if (m.idbMod) {
            return refModMeta[m.filename]?.kind !== 'audio';
        }
        return true;
    });
    const serverFilenames = mediaItems.map((m) =>
        m.idbMod ? undefined : m.filename,
    );
    const modIds = mediaItems.map((m) => (m.idbMod ? m.filename : undefined));
    const serverURLs = useImageURLs(serverFilenames);
    const modURLs = useModThumbURLs(modIds);
    const mediaRefs: MediaRef[] = mediaItems.map((m, i) =>
        m.idbMod
            ? {
                  url: m.filename ? (modURLs[m.filename] ?? '') : '',
                  kind: m.kind,
              }
            : { url: serverURLs[i] ?? '', kind: m.kind },
    );

    const {
        messages,
        error,
        sendMessage,
        reset,
        resetTo,
        abort,
        isComplete,
        isGenerating,
        isThinking,
        isConnecting,
    } = useOpenAIChat({ systemPrompt: systemPromptLoader });

    // The chat is written in ordinary sentences, so the danbooru list is noise
    // here — what belongs in it are the constructions of the user's own, typed
    // by a shortcut and expanded into the phrase they stand for.
    const currentTab = useCurrentTab();
    const { workflowTabs } = useContext(WorkflowTabsContext);
    const chatTagTabs = useMultiSetting(
        settings.custom_tags_chat_tabs,
        workflowTabs,
    );
    const tags = useTagCompletion({
        inputRef,
        commit: (text) => form.setValue('input', text),
        enabled: !!chatTagTabs?.includes(currentTab),
        customOnly: true,
        separator: '',
    });

    const scrollChatToBottom = useCallback(() => {
        const el = messagesBoxRef.current;
        el?.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }, []);

    useEffect(() => {
        if (
            isExpanded &&
            (messages.length !== lastMsgCount.current || isComplete)
        ) {
            lastMsgCount.current = messages.length;
            scrollChatToBottom();
        }
    }, [isComplete, isExpanded, messages.length, scrollChatToBottom]);

    useEffect(() => {
        if (isExpanded && (isConnecting || isThinking)) {
            scrollChatToBottom();
        }
    }, [isConnecting, isThinking, isExpanded, scrollChatToBottom]);

    if (
        !llmConfig?.model ||
        (allMediaFields.length > 0 && !llmConfig?.modelVision)
    ) {
        return null;
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!input.trim()) return;

        form.setValue('input', '');
        const firstMessage = !messages.some((m) => m.role === 'user');
        const rawInput = input.trim();
        const media =
            firstMessage && mediaRefs.length > 0 ? mediaRefs : undefined;
        await sendMessage(
            firstMessage && effectiveTransform
                ? effectiveTransform(rawInput)
                : rawInput,
            undefined,
            media,
        );
    };

    // Enter sends; Shift+Enter is left to the browser. A multiline TextField
    // renders a real <textarea>, which inserts that line break on its own,
    // caret and undo history intact. Nothing here may read `e.currentTarget`:
    // MUI spreads these props onto the wrapper <div>, which has no `value`.
    // While the tag popup is open with a tag highlighted, Enter belongs to it —
    // it expands the shortcut instead of sending the half-typed sentence.
    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (tags.onKeyDown(e)) {
            return;
        }
        if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey) {
            handleSubmit(e);
        }
    };

    const extractFirstMessageText = (content: string | ImagePart[]): string => {
        const text = Array.isArray(content)
            ? content.find((m) => m.type === 'text')?.text || ''
            : content;
        if (currentMode?.extractText) {
            return currentMode.extractText(text);
        }
        if (!effectiveTransform) {
            return text;
        }
        const marker = 'description=';
        const idx = text.indexOf(marker);
        return idx === -1 ? text : text.slice(idx + marker.length);
    };

    const handleResetChat = (full?: boolean) => {
        const firstMsg = messages.find((m) => m.role === 'user')?.content;
        reset();
        setTimeout(() => {
            if (!full && firstMsg) {
                form.setValue('input', extractFirstMessageText(firstMsg));
            }
            inputRef.current?.focus();
        }, 100);
    };

    const handleSendToPrompt = async (text: string) => {
        const transformed = transformAssistantMessage
            ? await transformAssistantMessage(text)
            : text;
        setValue(promptFieldName, transformed);
    };

    const handleRefine = () => {
        const rawPrompt = watch(promptFieldName);
        const promptText = typeof rawPrompt === 'string' ? rawPrompt : '';
        setRefineDialogOpen(false);
        reset();
        setTimeout(() => {
            form.setValue(
                'input',
                buildRefineMessage
                    ? buildRefineMessage(promptText)
                    : `Update the prompt: \n\n${promptText}`,
            );
            const el = inputRef.current;
            el?.focus();
            el?.setSelectionRange(19, 19);
        }, 100);
    };

    const handleEditMessage = (idx: number) => {
        const msg = messages[idx];
        if (msg.role !== 'user') {
            return;
        }
        const text = extractFirstMessageText(msg.content);
        resetTo(idx);
        setTimeout(() => {
            form.setValue('input', text);
            inputRef.current?.focus();
        }, 100);
    };

    const handleRegenerate = (assistantIndex: number) => {
        const userMessage = messages
            .slice(0, assistantIndex)
            .reverse()
            .find((v) => v.role === 'user');
        if (!userMessage) {
            return;
        }
        const userIndex = messages.indexOf(userMessage);
        sendMessage(
            { role: 'user', content: userMessage.content },
            messages.slice(0, userIndex),
        );
    };

    return (
        <Box
            sx={{
                display: 'flex',
                flexDirection: 'column',
                mb: 2,
                ...sx,
            }}
        >
            <Accordion
                expanded={isExpanded}
                onChange={(_, expanded) => setIsExpanded(expanded)}
            >
                <AccordionSummary
                    expandIcon={<ExpandMore />}
                    aria-controls='chat-content'
                    id='chat-header'
                    sx={{
                        '& .MuiAccordionSummary-content': {
                            alignItems: 'center',
                        },
                    }}
                >
                    {tr('controls.chat_title')}
                </AccordionSummary>
                <AccordionDetails
                    sx={{
                        p: { xs: 0, md: 2 },
                    }}
                >
                    {hasModes && modes && (
                        <Box sx={{ mb: 1.5 }}>
                            <ButtonGroup
                                size='small'
                                aria-label={tr('controls.chat_mode')}
                            >
                                {modes.map((m) => (
                                    <Button
                                        key={m.id}
                                        variant={
                                            mode === m.id ? 'contained' : 'outlined'
                                        }
                                        color='primary'
                                        onClick={() => setMode(m.id)}
                                    >
                                        {m.label}
                                    </Button>
                                ))}
                            </ButtonGroup>
                        </Box>
                    )}
                    <Box
                        ref={messagesBoxRef}
                        sx={{ maxHeight: 500, overflowY: 'auto' }}
                    >
                        <Box
                            sx={{
                                flex: 1,
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 1.5,
                            }}
                        >
                            {messages.map(
                                (msg, idx) =>
                                    msg.role !== 'system' &&
                                    !(
                                        msg.role === 'assistant' && !msg.content
                                    ) && (
                                        <ChatMessage
                                            msgRef={messagesEndRef}
                                            key={idx}
                                            role={msg.role}
                                            content={msg.content}
                                            onSendToPrompt={
                                                isComplete ||
                                                idx < messages.length - 1
                                                    ? handleSendToPrompt
                                                    : undefined
                                            }
                                            onRegenerate={
                                                msg.role === 'assistant' &&
                                                !isGenerating
                                                    ? () =>
                                                          handleRegenerate(idx)
                                                    : undefined
                                            }
                                            onEdit={
                                                msg.role === 'user' &&
                                                !isGenerating
                                                    ? () =>
                                                          handleEditMessage(idx)
                                                    : undefined
                                            }
                                        />
                                    ),
                            )}
                            {isConnecting && isGenerating && (
                                <BouncingTextIndicator text='CONNECTING' />
                            )}
                            {isThinking && isGenerating && (
                                <BouncingTextIndicator text='THINKING' />
                            )}
                            {error && (
                                <Box
                                    sx={{
                                        maxWidth: '95%',
                                        p: 1,
                                        borderRadius: 1,
                                        textAlign: 'center',
                                    }}
                                >
                                    <Typography variant='caption' color='error'>
                                        {error.message}
                                    </Typography>
                                </Box>
                            )}
                        </Box>
                    </Box>
                    <FormProvider {...form}>
                        <Box
                            component='form'
                            onSubmit={handleSubmit}
                            sx={{
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 1,
                                p: 1,
                            }}
                        >
                            <TextField
                                fullWidth
                                {...form.register('input')}
                                placeholder={tr('controls.chat_placeholder')}
                                size='small'
                                inputRef={inputRef}
                                multiline
                                onKeyDown={handleKeyDown}
                                onBlur={() => tags.onBlur()}
                            />
                            <TagSuggestion el={inputRef.current} {...tags.suggestion} />
                            <Box
                                sx={{
                                    display: 'flex',
                                    gap: 1,
                                    alignItems: 'center',
                                    flexWrap: { xs: 'wrap', sm: 'nowrap' },
                                }}
                            >
                                <Button
                                    type='submit'
                                    disabled={!input.trim()}
                                    variant='contained'
                                    size='medium'
                                    color='primary'
                                    startIcon={<Send />}
                                    sx={buttonSx}
                                >
                                    {tr('controls.chat_send')}
                                </Button>
                                <Button
                                    onClick={() => setRefineDialogOpen(true)}
                                    variant='outlined'
                                    size='medium'
                                    color='info'
                                    startIcon={<EditNote />}
                                    sx={buttonSx}
                                    disabled={isGenerating}
                                >
                                    {tr('controls.chat_refine')}
                                </Button>
                                {messages.some(
                                    (m) => m.role === 'assistant',
                                ) && (
                                    <>
                                        <Button
                                            onClick={() =>
                                                handleResetChat(false)
                                            }
                                            variant='outlined'
                                            size='medium'
                                            color='info'
                                            startIcon={<Person />}
                                            sx={buttonSx}
                                            disabled={isGenerating}
                                        >
                                            {tr('controls.chat_new_chat')}
                                        </Button>
                                        <Button
                                            onClick={() =>
                                                handleResetChat(true)
                                            }
                                            variant='outlined'
                                            size='medium'
                                            color='info'
                                            startIcon={<ClearAll />}
                                            sx={buttonSx}
                                            disabled={isGenerating}
                                        >
                                            {tr('controls.chat_clear')}
                                        </Button>
                                        {isGenerating && (
                                            <Button
                                                onClick={() => abort()}
                                                variant='outlined'
                                                size='medium'
                                                color='error'
                                                startIcon={<Cancel />}
                                                sx={buttonSx}
                                            >
                                                {tr('controls.chat_interrupt')}
                                            </Button>
                                        )}
                                    </>
                                )}
                            </Box>
                        </Box>
                    </FormProvider>
                </AccordionDetails>
            </Accordion>
            <Dialog
                open={refineDialogOpen}
                onClose={() => setRefineDialogOpen(false)}
                onKeyUp={(e) => e.key === 'Enter' && handleRefine()}
                aria-label={tr('controls.chat_refine_confirm')}
                role='dialog'
                aria-modal='true'
            >
                <DialogTitle>{tr('controls.chat_refine_confirm')}</DialogTitle>
                <DialogContent>
                    {tr('controls.chat_refine_confirm_content')}
                </DialogContent>
                <DialogActions>
                    <Button
                        onClick={handleRefine}
                        aria-label={tr('controls.ok')}
                    >
                        {tr('controls.ok')}
                    </Button>
                    <Button
                        onClick={() => setRefineDialogOpen(false)}
                        aria-label={tr('controls.cancel')}
                    >
                        {tr('controls.cancel')}
                    </Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
};
