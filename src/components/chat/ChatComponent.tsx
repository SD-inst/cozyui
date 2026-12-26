import { ExpandMore } from '@mui/icons-material';
import {
    Accordion,
    AccordionDetails,
    AccordionSummary,
    Box,
    Button,
    ButtonGroup,
    SxProps,
} from '@mui/material';
import { useMemo, useState } from 'react';
import { useFormContext } from 'react-hook-form';

import { useImageURLs, useModThumbURLs } from '../../hooks/useImageURL';
import { useLLMConfig } from '../../hooks/useLLMConfig';
import { useChatSection } from '../../hooks/useChatState';
import { MediaRef } from '../../hooks/useOpenAIChat';
import { useRefModMeta } from '../../hooks/useRefMods';
import { useTranslate } from '../../i18n/I18nContext';
import {
    buildStructuredPrompt,
    parseStructuredPrompt,
    pickSection,
} from '../../utils/structuredPrompt';
import { lazyPromptType, resolveLazyPrompt } from '../../utils/lazyPrompt';
import { promptTextOf } from '../../utils/promptField';
import { ext } from '../controls/fileExts';
import { UploadType } from '../controls/UploadType';
import { ChatSection, chatSectionType } from './ChatSection';
import { useTabName } from '../contexts/TabContext';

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

export type mediaFieldType = {
    name: string;
    kind: 'image' | 'video' | 'audio';
    itemField?: string;
    /** When set, the item's id is a modId — resolve thumbnail from IndexedDB */
    idbMod?: boolean;
};

/**
 * The two conversations a chat holds. A section is not a setting of one chat:
 * it has its own messages, its own request in flight, its own stored log and
 * its own history, and it is named by these strings in all of them.
 */
type chatModeId = 'generation' | 'editing';

const editingNotePrompt = () =>
    import('./prompts/editing').then((m) => m.editingNote);

/**
 * The editing prompt of a tab: the prompt it already gave the model for
 * writing, with the shared "revise rather than write" paragraph behind it.
 *
 * Reusing the generation prompt is what keeps an editing answer in the shape
 * the tab can consume — a chat that rewrites a six-section caption into a
 * paragraph has edited the prompt out of the workflow. Both halves are lazy
 * chunks and both are cached, so this costs no second download of anything.
 */
const withEditingNote =
    (base?: lazyPromptType): lazyPromptType =>
    async () => {
        const [note, baseText] = await Promise.all([
            resolveLazyPrompt(editingNotePrompt),
            resolveLazyPrompt(base),
        ]);
        // The note is always there; only the tab's own prompt can be missing.
        return baseText ? `${baseText}\n\n${note ?? ''}` : (note ?? '');
    };

/**
 * A tab overrides a section one field at a time: the ones it leaves out stay
 * the shared ones, so overriding only how the first message is built does not
 * silently drop the prompt that goes with it.
 */
const mergeSection = (
    base: chatSectionType,
    override?: chatSectionType,
): chatSectionType => {
    const merged = { ...base };
    if (override?.systemPrompt !== undefined) {
        merged.systemPrompt = override.systemPrompt;
    }
    if (override?.transformFirstMessage !== undefined) {
        merged.transformFirstMessage = override.transformFirstMessage;
    }
    if (override?.extractText !== undefined) {
        merged.extractText = override.extractText;
    }
    return merged;
};

export const ChatComponent = ({
    promptFieldName = 'prompt',
    mediaFields,
    systemPrompt,
    transformFirstMessage,
    extractText,
    transformAssistantMessage,
    editing,
    sx,
}: {
    promptFieldName?: string;
    mediaFields?: mediaFieldType[];
    /** The generation prompt, imported when a generation starts — see `lazyPromptType`. */
    systemPrompt?: lazyPromptType;
    /** Build the first user message of a generation dialog. */
    transformFirstMessage?: (text: string) => string;
    /** Recover the user's own text from a transformed first message. */
    extractText?: (content: string) => string;
    /** Rewrite an assistant message before it is written to the prompt field (e.g. compile a draft). May be async. */
    transformAssistantMessage?: (text: string) => string | Promise<string>;
    /**
     * What the editing section does with this tab's fields. Left out, it
     * revises `promptFieldName`: the first message carries the user's
     * instruction and the prompt as it stands, and the answer replaces it.
     */
    editing?: chatSectionType;
    sx?: SxProps;
}) => {
    const tr = useTranslate();
    const llmConfig = useLLMConfig();
    const { watch, getValues } = useFormContext();
    const tab_name = useTabName();
    const [isExpanded, setIsExpanded] = useState(false);
    // Remembered rather than kept here: switching to another tab unmounts the
    // whole controls column, and the user comes back to the dialog they left.
    const [mode, setMode] = useChatSection<chatModeId>(tab_name, 'generation');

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

    // The shared editing section: the tab's own prompt with the revision note
    // behind it, and a first message of "what to change" plus "what it says
    // now". `getValues` rather than a watched value, because the prompt is read
    // at the moment the message is built, not the moment the field last moved.
    const defaultEditing = useMemo<chatSectionType>(
        () => ({
            systemPrompt: withEditingNote(systemPrompt),
            transformFirstMessage: (text: string) => {
                const prompt = promptTextOf(getValues(promptFieldName));
                // A tab whose prompt is written for a canvas, a duration or
                // attached pictures says so in the lines the generation
                // transform puts above the description. Editing sends that
                // very message back — the prompt is revised for the state it
                // is written for — rather than the bare text, which would
                // edit blind: "make it vertical" with no `aspect=` to read is
                // a guess, and the ref mod labels would no longer name the
                // pictures the message carries.
                return buildStructuredPrompt([
                    ['instruction', text],
                    transformFirstMessage
                        ? ['current', transformFirstMessage(prompt)]
                        : ['prompt', prompt],
                ]);
            },
            extractText: (content: string) =>
                // The instruction back out of the message the transform built.
                // A message without one was not built by it — a dialog written
                // before this section existed, say — and its text is already
                // what the user typed.
                pickSection(parseStructuredPrompt(content), 'instruction') ??
                content,
        }),
        [systemPrompt, getValues, promptFieldName, transformFirstMessage],
    );

    const sections: Record<chatModeId, chatSectionType> = {
        generation: { systemPrompt, transformFirstMessage, extractText },
        editing: mergeSection(defaultEditing, editing),
    };

    if (
        !llmConfig?.model ||
        (allMediaFields.length > 0 && !llmConfig?.modelVision)
    ) {
        return null;
    }

    const modes: { id: chatModeId; label: string }[] = [
        { id: 'generation', label: tr('controls.chat_mode_generation') },
        { id: 'editing', label: tr('controls.chat_mode_editing') },
    ];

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
                    <Box
                        sx={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 1.5,
                        }}
                    >
                        <Box>
                            <ButtonGroup
                                size='small'
                                aria-label={tr('controls.chat_mode')}
                            >
                                {modes.map((m) => (
                                    <Button
                                        key={m.id}
                                        variant={
                                            mode === m.id
                                                ? 'contained'
                                                : 'outlined'
                                        }
                                        color='primary'
                                        onClick={() => setMode(m.id)}
                                    >
                                        {m.label}
                                    </Button>
                                ))}
                            </ButtonGroup>
                        </Box>
                        {/* Keyed by the section: switching is a different
                            conversation mounting, not this one rewritten. */}
                        <ChatSection
                            key={mode}
                            mode={mode}
                            section={sections[mode]}
                            mediaRefs={mediaRefs}
                            promptFieldName={promptFieldName}
                            transformAssistantMessage={
                                transformAssistantMessage
                            }
                            expanded={isExpanded}
                        />
                    </Box>
                </AccordionDetails>
            </Accordion>
        </Box>
    );
};
