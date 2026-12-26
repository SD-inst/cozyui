import { Cancel, ClearAll, Send } from '@mui/icons-material';
import {
    Box,
    Button,
    TextField,
    Typography,
} from '@mui/material';
import { useCallback, useContext, useEffect, useRef } from 'react';
import { FormProvider, useForm, useFormContext } from 'react-hook-form';

import { settings } from '../../hooks/settings';
import { useChatHistory, ChatHistoryItem } from '../../hooks/useChatHistory';
import { useChatDraft } from '../../hooks/useChatState';
import { useCurrentTab } from '../../hooks/useCurrentTab';
import { useMultiSetting } from '../../hooks/useSetting';
import {
    ImagePart,
    MediaRef,
    OpenAIMessage,
    useOpenAIChat,
} from '../../hooks/useOpenAIChat';
import { useTagCompletion } from '../../hooks/useTagCompletion';
import { useTranslate } from '../../i18n/I18nContext';
import { lazyPromptType } from '../../utils/lazyPrompt';
import { WorkflowTabsContext } from '../contexts/WorkflowTabsContext';
import { useTabName } from '../contexts/TabContext';
import { TagSuggestion } from '../controls/TagSuggestion';
import { BouncingTextIndicator } from './BouncingTextIndicator';
import { ChatHistoryMenu } from './ChatHistoryMenu';
import { ChatMessage } from './ChatMessage';

const buttonSx = {
    minWidth: { xs: 100, sm: 120 },
    px: { xs: 2, sm: 3 },
    gap: 0.5,
};

// A history row is a one-line reminder of a dialog, not a preview of it.
const PREVIEW_LENGTH = 120;

/**
 * What one chat section is: the prompt it answers with, and how the first
 * message of a dialog is written and read back.
 *
 * A tab supplies these for its editing section when the shared ones do not fit
 * — a music tab asks for its own fields rather than for the single prompt
 * field. See `ChatComponent`.
 */
export type chatSectionType = {
    /** Imported when this section starts a generation — see `lazyPromptType`. */
    systemPrompt?: lazyPromptType;
    /** Build the first user message (e.g. inject the current field values). */
    transformFirstMessage?: (text: string) => string;
    /** Recover the user's own text from a transformed first message. */
    extractText?: (content: string) => string;
};

/**
 * One conversation of the chat — the messages, the input, the buttons, and the
 * history of the dialogs this section has filed away.
 *
 * It is mounted once per section and keyed by it, so switching from generation
 * to editing is a different component with a different conversation rather
 * than one list rewritten. That is what keeps the two apart: each has its own
 * messages, its own in-flight request, and its own record in `db.chatLogs`.
 */
export const ChatSection = ({
    mode,
    section,
    mediaRefs,
    promptFieldName,
    transformAssistantMessage,
    expanded,
}: {
    /** The chat section: also its identity in the stored logs and history. */
    mode: string;
    section: chatSectionType;
    mediaRefs: MediaRef[];
    promptFieldName: string;
    transformAssistantMessage?: (text: string) => string | Promise<string>;
    expanded: boolean;
}) => {
    const tr = useTranslate();
    const { setValue } = useFormContext();

    const form = useForm({
        defaultValues: {
            input: '',
        },
    });
    const input = form.watch('input');
    const tab_name = useTabName();
    const messagesBoxRef = useRef<HTMLDivElement>(null);
    const lastMsgCount = useRef(0);
    const inputRef = useRef<HTMLTextAreaElement>(null);

    const {
        messages,
        error,
        sendMessage,
        reset,
        resetTo,
        load,
        abort,
        isComplete,
        isGenerating,
        isThinking,
        isConnecting,
    } = useOpenAIChat({ systemPrompt: section.systemPrompt, id: mode });

    const history = useChatHistory(mode);

    // The question typed but not sent belongs to this section and outlives it:
    // the chat unmounts on a tab switch and on a switch to the other section.
    const restoreDraft = useCallback(
        (text: string) => form.setValue('input', text),
        [form],
    );
    useChatDraft({ tab: tab_name, mode, text: input, restore: restoreDraft });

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
            expanded &&
            (messages.length !== lastMsgCount.current || isComplete)
        ) {
            lastMsgCount.current = messages.length;
            scrollChatToBottom();
        }
    }, [expanded, isComplete, messages.length, scrollChatToBottom]);

    useEffect(() => {
        if (expanded && (isConnecting || isThinking)) {
            scrollChatToBottom();
        }
    }, [isConnecting, isThinking, expanded, scrollChatToBottom]);

    // The text a message says, whatever parts it carries alongside it.
    const messageText = (content: string | ImagePart[]): string =>
        Array.isArray(content)
            ? content.find((m) => m.type === 'text')?.text || ''
            : content;

    // The user's own words out of a stored message: a first message built by
    // `transformFirstMessage` carries the field values it was given, and
    // re-editing a dialog is about the request, not about the scaffolding.
    const extractFirstMessageText = (content: string | ImagePart[]): string => {
        const text = messageText(content);
        if (section.extractText) {
            return section.extractText(text);
        }
        if (!section.transformFirstMessage) {
            return text;
        }
        const marker = 'description=';
        const idx = text.indexOf(marker);
        return idx === -1 ? text : text.slice(idx + marker.length);
    };

    // What a filed dialog is called by in the history menu: how the user
    // started asking, not what the model answered.
    const previewOf = (dialog: OpenAIMessage[]): string => {
        const first = dialog.find((m) => m.role === 'user');
        const text = first ? extractFirstMessageText(first.content) : '';
        return text.replace(/\s+/g, ' ').trim().slice(0, PREVIEW_LENGTH);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!input.trim()) return;

        form.setValue('input', '');
        const firstMessage = !messages.some((m) => m.role === 'user');
        const rawInput = input.trim();
        const media =
            firstMessage && mediaRefs.length > 0 ? mediaRefs : undefined;
        await sendMessage(
            firstMessage && section.transformFirstMessage
                ? section.transformFirstMessage(rawInput)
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

    const handleClear = async () => {
        // An empty chat files nothing: the list is short on purpose, and an
        // empty entry would push a real dialog out of it.
        await history.archive(messages, previewOf(messages));
        reset();
        setTimeout(() => inputRef.current?.focus(), 100);
    };

    // Swapping a stored dialog in is never destructive: what is on screen goes
    // into the list first, and the row it came out of goes back into it as
    // soon as it is cleared away again.
    const handleTake = async (item: ChatHistoryItem) => {
        const dialog = await history.take(item.id);
        if (!dialog) {
            return;
        }
        await history.archive(messages, previewOf(messages));
        load(dialog);
    };

    const handleSendToPrompt = async (text: string) => {
        const transformed = transformAssistantMessage
            ? await transformAssistantMessage(text)
            : text;
        setValue(promptFieldName, transformed);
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
                gap: 1,
            }}
        >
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
                            !(msg.role === 'assistant' && !msg.content) && (
                                <ChatMessage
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
                                            ? () => handleRegenerate(idx)
                                            : undefined
                                    }
                                    onEdit={
                                        msg.role === 'user' && !isGenerating
                                            ? () => handleEditMessage(idx)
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
                        <ChatHistoryMenu
                            entries={history.entries}
                            onTake={handleTake}
                            onRemove={history.remove}
                        />
                        {messages.length > 0 && (
                            <Button
                                onClick={handleClear}
                                variant='outlined'
                                size='medium'
                                color='info'
                                startIcon={<ClearAll />}
                                sx={buttonSx}
                                disabled={isGenerating}
                            >
                                {tr('controls.chat_clear')}
                            </Button>
                        )}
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
                    </Box>
                </Box>
            </FormProvider>
        </Box>
    );
};
