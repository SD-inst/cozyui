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
import { buildTagIndex } from '../../utils/tagIndex';
import { db } from '../history/db';

const sendMessage = vi.fn();

// The chat hook owns the network and the per-tab IndexedDB log; what is under
// test here is only the wiring of the input field.
vi.mock('../../hooks/useOpenAIChat', () => ({
    useOpenAIChat: () => ({
        messages: [],
        error: null,
        sendMessage,
        reset: () => {},
        resetTo: () => {},
        abort: () => {},
        isComplete: false,
        isGenerating: false,
        isThinking: false,
        isConnecting: false,
    }),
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

// The chat reads the tab form through useFormContext, and the tab it belongs to
// through Redux — the latter decides whether the user's own tags are expanded
// in this chat at all.
const Harness = ({ currentTab = '' }: { currentTab?: string }) => {
    const store = configureStore({ reducer: { config, tab } });
    if (currentTab) {
        store.dispatch(setTab(currentTab));
    }
    const form = useForm({ defaultValues: { prompt: '' } });
    return (
        <Provider store={store}>
            <FormProvider {...form}>
                <ChatComponent promptFieldName='prompt' />
            </FormProvider>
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

const openChat = (currentTab?: string): HTMLTextAreaElement => {
    render(<Harness currentTab={currentTab} />);
    fireEvent.click(screen.getByText('Chat'));
    return screen.getByRole('textbox') as HTMLTextAreaElement;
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

describe('ChatComponent input keys', () => {
    beforeEach(() => {
        sendMessage.mockReset();
    });

    it('sends on Enter and clears the field', async () => {
        const area = openChat();
        fireEvent.change(area, { target: { value: '  a cat  ' } });

        // Enter must be cancelled: left to the browser it would also append a
        // line break to the field the send has just emptied.
        expect(fireEvent.keyDown(area, { key: 'Enter' })).toBe(false);

        await waitFor(() =>
            expect(sendMessage).toHaveBeenCalledWith(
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
        expect(sendMessage).not.toHaveBeenCalled();
        expect(area.value).toBe('one two');
    });

    it('does not send on Ctrl+Enter', () => {
        const area = openChat();
        fireEvent.change(area, { target: { value: 'a cat' } });

        expect(
            fireEvent.keyDown(area, { key: 'Enter', ctrlKey: true }),
        ).toBe(true);
        expect(sendMessage).not.toHaveBeenCalled();
    });
});

describe('ChatComponent custom tags', () => {
    beforeEach(async () => {
        sendMessage.mockReset();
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
        await waitFor(() =>
            expect(area.value).toBe('single static shot'),
        );
        expect(sendMessage).not.toHaveBeenCalled();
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
        await waitFor(() => expect(sendMessage).toHaveBeenCalled());
        expect(area.value).toBe('');
    });
});
