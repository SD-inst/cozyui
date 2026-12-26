import 'fake-indexeddb/auto';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FormProvider, useForm } from 'react-hook-form';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatComponent } from './ChatComponent';
import { config } from '../../redux/config';
import { setTab, tab } from '../../redux/tab';
import { settings } from '../../hooks/settings';
import {
    archiveSection,
    listChatHistory,
} from '../../hooks/useChatHistory';
import { buildTagIndex } from '../../utils/tagIndex';
import { db } from '../history/db';
import { readChatDraft } from '../../hooks/useChatState';
import { TabContext, TabContextValueType } from '../contexts/TabContext';
import type { OpenAIMessage } from '../../hooks/useOpenAIChat';

// The chat hook owns the network and the per-tab IndexedDB log; what is under
// test here is the wiring around it — which section it is asked for, and what
// the buttons above the input do to the dialog it holds.
const chatMock = {
    id: '',
    messages: [] as OpenAIMessage[],
    sendMessage: vi.fn(),
    reset: vi.fn(),
    resetTo: vi.fn(),
    load: vi.fn(),
    abort: vi.fn(),
};

vi.mock('../../hooks/useOpenAIChat', () => ({
    useOpenAIChat: ({ id }: { id: string }) => {
        chatMock.id = id;
        return {
            messages: chatMock.messages,
            error: null,
            sendMessage: chatMock.sendMessage,
            reset: chatMock.reset,
            resetTo: chatMock.resetTo,
            load: chatMock.load,
            abort: chatMock.abort,
            isComplete: false,
            isGenerating: false,
            isThinking: false,
            isConnecting: false,
        };
    },
}));

vi.mock('../../hooks/useLLMConfig', () => ({
    useLLMConfig: () => ({
        baseURL: 'https://llm.test/v1',
        apiKey: 'sk-test',
        model: 'test-model',
    }),
}));

vi.mock('../../hooks/useApiURL', () => ({
    useApiURL: () => 'http://comfy.test',
}));

const TAB = 'SD';

// The chat reads the tab form through useFormContext, and the tab it belongs to
// through Redux — the latter decides whether the user's own tags are expanded
// in this chat at all, the former is whose dialogs the history is filed under.
const Harness = ({
    currentTab = '',
    promptValue = '',
    withTransform = false,
}: {
    currentTab?: string;
    promptValue?: unknown;
    /** A tab whose first message states what the prompt is written for. */
    withTransform?: boolean;
}) => {
    const store = configureStore({ reducer: { config, tab } });
    if (currentTab) {
        store.dispatch(setTab(currentTab));
    }
    const form = useForm({ defaultValues: { prompt: promptValue } });
    const ctx: TabContextValueType = {
        tab_name: TAB,
        api: TAB,
        handlers: {},
        setValue: () => {},
        handleCtrlEnter: () => {},
    };
    return (
        <Provider store={store}>
            <TabContext.Provider value={ctx}>
                <FormProvider {...form}>
                    <ChatComponent
                        promptFieldName='prompt'
                        transformFirstMessage={
                            withTransform
                                ? (text: string) =>
                                      `length=85\naspect=16:9\ndescription=${text}`
                                : undefined
                        }
                    />
                </FormProvider>
            </TabContext.Provider>
        </Provider>
    );
};

// MUI mounts the accordion body only once it is open, so the field only exists
// after the header is clicked.
// A browser fires `input` before `change`, and the completion takes the
// fragment from the input event — a test that only fires `change` never really
// types anything.
const typeInto = (area: HTMLTextAreaElement, text: string) => {
    const write = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value',
    )?.set as (this: HTMLTextAreaElement, value: string) => void;
    write.call(area, text);
    fireEvent.input(area);
    fireEvent.change(area, { target: { value: text } });
};

const openChat = (currentTab?: string): HTMLTextAreaElement =>
    renderChat({ currentTab }).area;

/**
 * Opens the chat and hands back the input plus a `refresh` that re-renders it.
 * The dialog on screen comes from the mocked hook, so a test that wants the
 * chat to hold something sets it and refreshes — the way a finished generation
 * would.
 */
const renderChat = (
    opts: {
        currentTab?: string;
        promptValue?: unknown;
        withTransform?: boolean;
    } = {},
) => {
    const harness = <Harness {...opts} />;
    const utils = render(harness);
    fireEvent.click(screen.getByText('Chat'));
    const area = screen.getByRole('textbox') as HTMLTextAreaElement;
    return {
        ...utils,
        area,
        refresh: () => utils.rerender(harness),
    };
};

// A throw inside a React event handler never reaches `fireEvent` — React
// rethrows it as an uncaught window error, which is how the user's page went
// down. Capturing it is what makes the test fail on the throw itself.
const captureWindowErrors = () => {
    const messages: string[] = [];
    const listener = (e: ErrorEvent) => messages.push(e.message);
    window.addEventListener('error', listener);
    return () => {
        window.removeEventListener('error', listener);
        return messages;
    };
};

const dialog = (text: string): OpenAIMessage[] => [
    { role: 'user', content: text },
    { role: 'assistant', content: `answer about ${text}` },
];

// A chat keeps its dialog, its unsent question and the section it was left in
// under the tab's name; every test starts from a chat none of that touched.
beforeEach(async () => {
    await db.chatLogs.clear();
    await db.chatHistory.clear();
    await db.chatDrafts.clear();
    await db.chatSections.clear();
});

describe('ChatComponent input keys', () => {
    beforeEach(() => {
        chatMock.sendMessage.mockReset();
        chatMock.messages = [];
    });

    it('sends on Enter and clears the field', async () => {
        const area = openChat();
        fireEvent.change(area, { target: { value: '  a cat  ' } });

        // Enter must be cancelled: left to the browser it would also append a
        // line break to the field the send has just emptied.
        expect(fireEvent.keyDown(area, { key: 'Enter' })).toBe(false);

        await waitFor(() =>
            expect(chatMock.sendMessage).toHaveBeenCalledWith(
                'a cat',
                undefined,
                undefined,
            ),
        );
        expect(area.value).toBe('');
    });

    it('leaves the Shift+Enter line break to the browser', () => {
        const area = openChat();
        fireEvent.change(area, { target: { value: 'one two' } });
        area.setSelectionRange(3, 3);
        const uncaught = captureWindowErrors();

        // The break is the browser's own doing in a <textarea>, so the handler
        // must neither send nor cancel the key. It used to rebuild the value by
        // hand off `e.currentTarget`, which MUI points at the wrapper <div>:
        // reading its missing `value` threw on every Shift+Enter, and the
        // uncaught throw took the whole page down.
        expect(fireEvent.keyDown(area, { key: 'Enter', shiftKey: true })).toBe(
            true,
        );
        expect(uncaught()).toEqual([]);
        expect(chatMock.sendMessage).not.toHaveBeenCalled();
        expect(area.value).toBe('one two');
    });

    it('does not send on Ctrl+Enter', () => {
        const area = openChat();
        fireEvent.change(area, { target: { value: 'a cat' } });

        expect(
            fireEvent.keyDown(area, { key: 'Enter', ctrlKey: true }),
        ).toBe(true);
        expect(chatMock.sendMessage).not.toHaveBeenCalled();
    });
});

describe('ChatComponent custom tags', () => {
    beforeEach(async () => {
        chatMock.sendMessage.mockReset();
        await db.customTags.clear();
        await db.settings.delete(settings.custom_tags_chat_tabs);
        await db.customTags.put({
            name: 'single static shot',
            alias: ['sss'],
            index: buildTagIndex('single static shot', ['sss']),
            updatedAt: Date.now(),
        });
    });

    it('expands a shortcut of the user’s own instead of sending it', async () => {
        await db.settings.put({
            name: settings.custom_tags_chat_tabs,
            value: JSON.stringify(['SD']),
        });
        const area = openChat('SD');
        // The shortcut is typed with the slash that opens the menu.
        // The list of tabs this chat expands shortcuts in comes out of
        // IndexedDB a tick after mount, and until it arrives the field does not
        // complete at all, so the wait covers that too.
        await waitFor(() => {
            typeInto(area, '/sss');
            expect(screen.queryByText(/single static shot/)).toBeInTheDocument();
        });
        // The tag is offered with the alias in front of it.
        expect(screen.getByText(/single static shot/)).toHaveTextContent(
            'sss ⇒ single static shot',
        );

        // Enter belongs to the highlighted tag: the half-typed sentence must not
        // go out, and the shortcut is replaced by the phrase it stands for.
        fireEvent.keyDown(area, { key: 'Enter' });
        await waitFor(() => expect(area.value).toBe('single static shot'));
        expect(chatMock.sendMessage).not.toHaveBeenCalled();
    });

    it('sends normally on a tab where the user’s own tags are not enabled', async () => {
        await db.settings.put({
            name: settings.custom_tags_chat_tabs,
            value: JSON.stringify([]),
        });
        const area = openChat('SD');
        typeInto(area, '/sss');
        // Past the deferred lookup, nothing has been offered to expand. The
        // lookup is a timeout, so it is flushed inside `act`.
        await act(async () => {
            await new Promise((r) => setTimeout(r, 50));
        });
        fireEvent.keyDown(area, { key: 'Enter' });
        await waitFor(() => expect(chatMock.sendMessage).toHaveBeenCalled());
        expect(area.value).toBe('');
    });
});

describe('ChatComponent sections', () => {
    beforeEach(() => {
        chatMock.sendMessage.mockReset();
        chatMock.reset.mockReset();
        chatMock.load.mockReset();
        chatMock.messages = [];
        db.chatHistory.clear();
    });

    it('gives each section its own dialog', () => {
        renderChat();

        // The dialog on screen is the generation one, and its hook is the one
        // addressed by that section's name — which is also the name its stored
        // log and its history are kept under.
        expect(chatMock.id).toBe('generation');

        fireEvent.click(screen.getByText('Editing'));

        // A different conversation, not this one rewritten: a different hook,
        // and the generation dialog is left where it is in the log.
        expect(chatMock.id).toBe('editing');
    });

    it('hands the editing section the prompt the user can see', async () => {
        // `DoublePromptInput` keeps its text next to the toggle that
        // duplicates it, so on those tabs the prompt field is an object. The
        // editing message asks for the prompt, not for the control's state.
        renderChat({ promptValue: { text: 'a cat in the rain', duplicate: true } });
        fireEvent.click(screen.getByText('Editing'));
        const area = screen.getByRole('textbox') as HTMLTextAreaElement;

        fireEvent.change(area, { target: { value: 'warmer light' } });
        fireEvent.keyDown(area, { key: 'Enter' });

        await waitFor(() =>
            expect(chatMock.sendMessage).toHaveBeenCalledWith(
                '// instruction\nwarmer light\n// prompt\na cat in the rain',
                undefined,
                undefined,
            ),
        );
    });

    it('carries what the prompt was written for into the editing dialog', async () => {
        // The canvas, the duration and the reference labels are what a caption
        // is composed for. An editing instruction that cannot see them edits
        // blind — "make it vertical" is a guess, and the `Picture N` labels no
        // longer name the pictures the message carries.
        renderChat({
            promptValue: 'a cat on a windowsill',
            withTransform: true,
        });
        fireEvent.click(screen.getByText('Editing'));
        const area = screen.getByRole('textbox') as HTMLTextAreaElement;

        fireEvent.change(area, { target: { value: 'make it vertical' } });
        fireEvent.keyDown(area, { key: 'Enter' });

        await waitFor(() =>
            expect(chatMock.sendMessage).toHaveBeenCalledWith(
                [
                    '// instruction',
                    'make it vertical',
                    // The very message the current prompt came from, so the
                    // model edits for the state it is now written for.
                    '// current',
                    'length=85',
                    'aspect=16:9',
                    'description=a cat on a windowsill',
                ].join('\n'),
                undefined,
                undefined,
            ),
        );
    });

    it('leaves the generation message the tab built as it is', async () => {
        renderChat({ withTransform: true });
        const area = screen.getByRole('textbox') as HTMLTextAreaElement;

        fireEvent.change(area, { target: { value: 'a cat' } });
        fireEvent.keyDown(area, { key: 'Enter' });

        await waitFor(() =>
            expect(chatMock.sendMessage).toHaveBeenCalledWith(
                'length=85\naspect=16:9\ndescription=a cat',
                undefined,
                undefined,
            ),
        );
    });

    it('offers no way to start over that is not editing the first message', () => {
        chatMock.messages = dialog('a cat');
        renderChat().refresh();

        // "New chat" and "Refine" both threw a dialog away to start another
        // one. Editing the first message does the same and keeps the text of
        // the ones before it, so it is the only one of the three worth a
        // button.
        expect(screen.queryByText('New Chat')).not.toBeInTheDocument();
        expect(screen.queryByText('Refine')).not.toBeInTheDocument();
        expect(screen.getByText('Clear')).toBeInTheDocument();
    });
});

describe('ChatComponent history', () => {
    beforeEach(async () => {
        chatMock.reset.mockReset();
        chatMock.load.mockReset();
        chatMock.messages = [];
        await db.chatHistory.clear();
    });

    it('files the dialog away when the chat is cleared', async () => {
        chatMock.messages = dialog('a cat in the rain');
        const { refresh } = renderChat();
        refresh();

        fireEvent.click(screen.getByText('Clear'));

        await waitFor(async () =>
            expect(
                (await listChatHistory(TAB, 'generation', 10)).map(
                    (item) => item.preview,
                ),
            ).toEqual(['a cat in the rain']),
        );
        await waitFor(() => expect(chatMock.reset).toHaveBeenCalled());
    });

    it('files nothing when there is no dialog to file', async () => {
        const { refresh } = renderChat();
        refresh();

        // An empty entry would cost a real dialog its place in a list the user
        // keeps short on purpose — so there is nothing to click.
        expect(screen.queryByText('Clear')).not.toBeInTheDocument();
        await waitFor(() => expect(db.chatHistory.count()).resolves.toBe(0));
    });

    it('puts the dialog on screen into the history when another is taken out', async () => {
        await archiveSection(TAB, 'editing', dialog('an old one'), 'an old one', 10);
        chatMock.messages = dialog('the one in the way');
        const { refresh } = renderChat();
        refresh();
        fireEvent.click(screen.getByText('Editing'));
        refresh();

        fireEvent.click(screen.getByText('History'));
        await waitFor(() => expect(screen.getByText('an old one')).toBeInTheDocument());
        fireEvent.click(screen.getByText('an old one'));

        // Nothing is lost by the swap: what was on screen went into the list in
        // place of what came out of it.
        await waitFor(() =>
            expect(chatMock.load).toHaveBeenCalledWith(dialog('an old one')),
        );
        expect(chatMock.load).toHaveBeenCalledWith(dialog('an old one'));
        expect(
            (await listChatHistory(TAB, 'editing', 10)).map((i) => i.preview),
        ).toEqual(['the one in the way']);
    });

    it('asks before throwing a stored dialog away', async () => {
        await archiveSection(TAB, 'generation', dialog('doomed'), 'doomed', 10);
        renderChat();

        fireEvent.click(screen.getByText('History'));
        await waitFor(() => expect(screen.getByText('doomed')).toBeInTheDocument());
        fireEvent.click(screen.getByLabelText('Delete dialog'));

        // Asked, not done: the row is still there until the answer is yes.
        await waitFor(() =>
            expect(screen.getByText('Delete this dialog?')).toBeInTheDocument(),
        );
        expect(await db.chatHistory.count()).toBe(1);

        fireEvent.click(screen.getByText('OK'));
        await waitFor(() => expect(db.chatHistory.count()).resolves.toBe(0));
    });
});

describe('ChatComponent state that outlives it', () => {
    beforeEach(() => {
        chatMock.messages = [];
        chatMock.id = '';
    });

    it('keeps the unsent question when the chat is remounted', async () => {
        // The controls column of a tab is not rendered while another tab is
        // selected, so switching away to check a value unmounts the chat — and
        // a long question is not something the user should have to retype.
        const { unmount } = renderChat();
        fireEvent.change(screen.getByRole('textbox'), {
            target: { value: 'a long question I do not want to retype' },
        });

        unmount();
        renderChat();

        await waitFor(() =>
            expect(screen.getByRole('textbox')).toHaveValue(
                'a long question I do not want to retype',
            ),
        );
    });

    it('keeps the question of each section to itself', async () => {
        renderChat();
        fireEvent.change(screen.getByRole('textbox'), {
            target: { value: 'for the generation dialog' },
        });

        fireEvent.click(screen.getByText('Editing'));
        // A different section, so a different — empty — pending question.
        await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(''));

        fireEvent.click(screen.getByText('Generation'));
        await waitFor(() =>
            expect(screen.getByRole('textbox')).toHaveValue(
                'for the generation dialog',
            ),
        );
    });

    it('comes back to the section the chat was left in', async () => {
        const { unmount } = renderChat();
        fireEvent.click(screen.getByText('Editing'));
        await waitFor(() => expect(chatMock.id).toBe('editing'));

        unmount();
        renderChat();

        // Otherwise the user returns to the generation dialog looking at the
        // draft of the other one.
        await waitFor(() => expect(chatMock.id).toBe('editing'));
    });

    it('forgets the question once it is sent', async () => {
        const { unmount } = renderChat();
        fireEvent.change(screen.getByRole('textbox'), {
            target: { value: 'a cat' },
        });
        // Pending text is stored while the field settles — and sending it has
        // to take it away again, or the question comes back after it was asked.
        await waitFor(() =>
            expect(readChatDraft(TAB, 'generation')).resolves.toBe('a cat'),
        );

        fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
        await waitFor(() => expect(chatMock.sendMessage).toHaveBeenCalled());
        await waitFor(() =>
            expect(readChatDraft(TAB, 'generation')).resolves.toBe(''),
        );

        unmount();
        renderChat();
        await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(''));
    });
});
