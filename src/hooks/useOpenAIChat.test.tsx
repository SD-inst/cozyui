import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useOpenAIChat } from './useOpenAIChat';

const mockLLMConfig = {
    baseURL: 'https://api.test/v1',
    apiKey: 'sk-test',
    model: 'test-model',
    modelVision: 'test-vision',
    temperature: 0.7,
};

vi.mock('./useLLMConfig', () => ({
    useLLMConfig: () => mockLLMConfig,
}));

vi.mock('./useSetting', () => ({
    useBooleanSetting: () => false,
    settings: { chat_stream: 'chat_stream' },
}));

vi.mock('./settings', () => ({
    settings: { chat_stream: 'chat_stream' },
}));

vi.mock('./useMessageProcessor', () => ({
    useMessageProcessor: () => ({
        processUserMessage: (content: string) => ({
            role: 'user' as const,
            content,
        }),
    }),
}));

vi.mock('../components/contexts/TabContext', () => ({
    useTabName: () => 'T2V',
}));

vi.mock('../redux/hooks', () => ({
    useAppSelector: () => 0,
    useAppDispatch: () => () => {},
}));

// What the per-tab log holds when the hook reads it. Only ever a serialized
// array; a test sets it to stand in for a chat restored from an older build.
let storedChat: string | null = null;

// `vi.hoisted` because the mock factory runs while the imports of this file are
// still being resolved — a plain module-scope `const` would still be in its
// temporal dead zone by then.
/** What the hook writes to the per-tab log. */
type chatLogWrite = { tab: string; id: string; messages: string };

const { chatLogPut } = vi.hoisted(() => ({
    chatLogPut: vi.fn<(log: chatLogWrite) => Promise<void>>(() =>
        Promise.resolve(),
    ),
}));

vi.mock('../components/history/db', () => ({
    db: {
        chatLogs: {
            where: () => ({
                delete: () => Promise.resolve(),
                first: () =>
                    Promise.resolve(
                        storedChat ? { messages: storedChat } : null,
                    ),
            }),
            put: chatLogPut,
        },
    },
}));

const Harness = ({
    systemPrompt,
}: {
    systemPrompt?: string | (() => Promise<string>);
}) => {
    const chat = useOpenAIChat({ systemPrompt });
    return (
        <div>
            <div data-testid="isComplete">{String(chat.isComplete)}</div>
            <div data-testid="isGenerating">{String(chat.isGenerating)}</div>
            <div data-testid="isConnecting">{String(chat.isConnecting)}</div>
            <div data-testid="isThinking">{String(chat.isThinking)}</div>
            <div data-testid="msgCount">{chat.messages.length}</div>
            <div data-testid="error">{chat.error?.message ?? ''}</div>
            <button
                data-testid="send"
                onClick={() => chat.sendMessage('hello world')}
            >
                send
            </button>
            <button data-testid="abort" onClick={() => chat.abort()}>
                abort
            </button>
            <button data-testid="reset" onClick={() => chat.reset()}>
                reset
            </button>
            <button
                data-testid="load"
                onClick={() =>
                    chat.load([{ role: 'user', content: 'from the archive' }])
                }
            >
                load
            </button>
        </div>
    );
};

/** A successful non-streaming completion, with the request it was sent with. */
type fetchStub = (
    url: string,
    init?: RequestInit,
) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

const stubCompletion = (content = 'Hi there!') => {
    const fetchMock = vi.fn<fetchStub>();
    fetchMock.mockImplementation(async () => ({
        ok: true,
        json: () => Promise.resolve({ choices: [{ message: { content } }] }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
};

/** The `messages` array of the nth request the hook sent. */
const sentMessages = (fetchMock: ReturnType<typeof stubCompletion>, n = 0) => {
    const body = fetchMock.mock.calls[n]?.[1]?.body;
    if (typeof body !== 'string') {
        throw new Error('the chat sent the API no request body');
    }
    return JSON.parse(body).messages;
};

describe('useOpenAIChat state machine', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        storedChat = null;
    });

    it('initial state: not generating, not connecting, not complete', () => {
        render(<Harness />);
        expect(screen.getByTestId('isGenerating')).toHaveTextContent('false');
        expect(screen.getByTestId('isConnecting')).toHaveTextContent('false');
        expect(screen.getByTestId('isComplete')).toHaveTextContent('false');
    });

    it('imports the system prompt when a generation starts, not on mount', async () => {
        const loader = vi.fn(() => Promise.resolve('You are helpful.'));
        const fetchMock = stubCompletion();

        render(<Harness systemPrompt={loader} />);
        // Every prompt module is a chunk of its own; mounting a tab — which
        // happens for all of them at startup — must not fetch any of them.
        expect(loader).not.toHaveBeenCalled();

        screen.getByTestId('send').click();
        await waitFor(() => {
            expect(screen.getByTestId('isComplete')).toHaveTextContent('true');
        });

        expect(loader).toHaveBeenCalledTimes(1);
        expect(sentMessages(fetchMock)).toEqual([
            { role: 'system', content: 'You are helpful.' },
            { role: 'user', content: 'hello world' },
        ]);
    });

    it('keeps the system prompt out of the chat, so the log does not store it', async () => {
        stubCompletion();
        render(
            <Harness systemPrompt={() => Promise.resolve('You are helpful.')} />,
        );

        screen.getByTestId('send').click();
        await waitFor(() => {
            expect(screen.getByTestId('isComplete')).toHaveTextContent('true');
        });
        // User + assistant only: the prompt exists solely in the request.
        expect(screen.getByTestId('msgCount')).toHaveTextContent('2');
    });

    it('reuses the imported prompt for the next generation', async () => {
        const loader = vi.fn(() => Promise.resolve('You are helpful.'));
        const fetchMock = stubCompletion();

        render(<Harness systemPrompt={loader} />);
        screen.getByTestId('send').click();
        await waitFor(() => {
            expect(screen.getByTestId('isComplete')).toHaveTextContent('true');
        });
        screen.getByTestId('send').click();
        await waitFor(() => {
            expect(sentMessages(fetchMock, 1)).toHaveLength(4);
        });

        expect(loader).toHaveBeenCalledTimes(1);
        expect(sentMessages(fetchMock, 1)[0]).toEqual({
            role: 'system',
            content: 'You are helpful.',
        });
    });

    it('replaces the system message of a chat stored by an older build', async () => {
        storedChat = JSON.stringify([
            { role: 'system', content: 'An outdated prompt' },
            { role: 'user', content: 'earlier' },
        ]);
        const fetchMock = stubCompletion();

        render(
            <Harness
                systemPrompt={() => Promise.resolve('The live prompt')}
            />,
        );
        await waitFor(() => {
            expect(screen.getByTestId('msgCount')).toHaveTextContent('2');
        });

        screen.getByTestId('send').click();
        await waitFor(() => {
            expect(screen.getByTestId('isComplete')).toHaveTextContent('true');
        });
        expect(sentMessages(fetchMock)).toEqual([
            { role: 'system', content: 'The live prompt' },
            { role: 'user', content: 'earlier' },
            { role: 'user', content: 'hello world' },
        ]);
    });

    it('reports a prompt that fails to import, and imports it on the next try', async () => {
        let offline = true;
        const loader = vi.fn(() =>
            offline
                ? Promise.reject(new Error('Failed to fetch chunk'))
                : Promise.resolve('You are helpful.'),
        );
        const fetchMock = stubCompletion();

        render(<Harness systemPrompt={loader} />);
        screen.getByTestId('send').click();
        await waitFor(() => {
            expect(screen.getByTestId('isGenerating')).toHaveTextContent(
                'false',
            );
        });
        expect(screen.getByTestId('isComplete')).toHaveTextContent('false');
        expect(screen.getByTestId('error')).toHaveTextContent(
            'Failed to fetch chunk',
        );
        // Nothing was sent to the API, and nothing was cached: the next
        // generation gets to import the prompt for real.
        expect(fetchMock).not.toHaveBeenCalled();

        offline = false;
        screen.getByTestId('send').click();
        await waitFor(() => {
            expect(screen.getByTestId('isComplete')).toHaveTextContent('true');
        });
        expect(loader).toHaveBeenCalledTimes(2);
        expect(sentMessages(fetchMock)[0]).toEqual({
            role: 'system',
            content: 'You are helpful.',
        });
    });

    it('sendMessage sets isConnecting and isGenerating to true, completes on success', async () => {
        const fetchMock = stubCompletion();

        render(<Harness />);
        screen.getByTestId('send').click();

        await waitFor(() => {
            expect(screen.getByTestId('isComplete')).toHaveTextContent('true');
        });
        expect(screen.getByTestId('msgCount')).toHaveTextContent('2');
        expect(screen.getByTestId('isGenerating')).toHaveTextContent('false');
        expect(fetchMock).toHaveBeenCalled();
    });

    // The chat history hands a dialog back to the chat; nothing else would
    // make it survive a reload, because the log is what the next mount reads.
    it('writes a loaded dialog to the log', async () => {
        render(<Harness />);

        fireEvent.click(screen.getByTestId('load'));
        await waitFor(() =>
            expect(screen.getByTestId('msgCount')).toHaveTextContent('1'),
        );
        expect(screen.getByTestId('isComplete')).toHaveTextContent('true');

        await waitFor(() => expect(chatLogPut).toHaveBeenCalled());
        const written = chatLogPut.mock.lastCall?.[0];
        if (!written) {
            throw new Error('the loaded dialog never reached the log');
        }
        expect(written.id).toBe('main');
        expect(JSON.parse(written.messages)).toEqual([
            { role: 'user', content: 'from the archive' },
        ]);
    });

    it('sets error state when fetch fails', async () => {
        const fetchMock = vi.fn(() =>
            Promise.resolve({
                ok: false,
                status: 500,
                statusText: 'Internal Server Error',
                json: () => Promise.resolve({}),
            }),
        );
        vi.stubGlobal('fetch', fetchMock);

        render(<Harness />);
        screen.getByTestId('send').click();

        await waitFor(() => {
            expect(screen.getByTestId('isGenerating')).toHaveTextContent(
                'false',
            );
        });
        expect(screen.getByTestId('isComplete')).toHaveTextContent('false');
    });
});
