import '@testing-library/jest-dom/vitest';
import { act, render } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { WSReceiver } from './WSReceiver';
import { progress } from '../redux/progress';
import { tab } from '../redux/tab';
import { config } from '../redux/config';
import { preview } from '../redux/preview';
import { I18nContext, defaultValue } from '../i18n/I18nContext';
import { polyglot } from '../testUtils';
import { setStatus, statusEnum } from '../redux/progress';
import { clearPrompt, setPrompt } from '../redux/tab';

vi.mock('react-hot-toast', () => ({
    default: {
        success: () => {},
        error: () => {},
    },
}));

let wsCallbacks: {
    onMessage: ((ev: any) => void) | null;
    onOpen: ((ev: any) => void) | null;
};

vi.mock('../hooks/useWebSocket', () => ({
    useWebSocket: (
        _url: string,
        onMessage?: (ev: any) => void,
        onOpen?: (ev: any) => void,
    ) => {
        wsCallbacks = {
            onMessage: onMessage ?? null,
            onOpen: onOpen ?? null,
        };
    },
}));

const sendJson = (type: string, data: any) => {
    wsCallbacks.onMessage?.({ data: JSON.stringify({ type, data }) });
};

const u32 = (n: number): number[] => [
    (n >>> 24) & 0xff,
    (n >>> 16) & 0xff,
    (n >>> 8) & 0xff,
    n & 0xff,
];

/** A binary message on the ComfyUI socket: the 4-byte event id, then payload. */
const sendBinary = (eventId: number, ...payload: number[]) => {
    const bytes = new Uint8Array([...u32(eventId), ...payload]);
    wsCallbacks.onMessage?.({ data: bytes.buffer });
};

const fireOpen = () => {
    wsCallbacks.onOpen?.({});
};

const makeStore = (overrides: any = {}) =>
    configureStore({
        reducer: { progress, config, tab, preview },
        preloadedState: {
            config: {
                client_id: 'test-client',
                api: 'http://localhost:8188',
                tabs: {},
                object_info: {},
                loaded: [true, true] as [boolean, boolean],
            },
            progress: {
                min: 0,
                max: 0,
                value: -1,
                current_node: '',
                queue: 0,
                status: '',
                status_message: '',
                start_ts: 0,
                end_ts: 0,
                connected: false,
                node_events: [] as any[],
                ...overrides,
            },
            tab: {
                current_tab: '',
                api: {},
                prompt: {},
                params: { tab: '', values: {} },
                result: {},
            },
            preview: { frames: [], length: 0, rate: 0 },
        } as any,
        middleware: (gdm: any) => gdm({ serializableCheck: false }),
    } as any);

const renderReceiver = (store: ReturnType<typeof makeStore>) => {
    return render(
        <Provider store={store}>
            <I18nContext.Provider
                value={{ ...defaultValue, polyglot, locale: 'en' }}
            >
                <WSReceiver />
            </I18nContext.Provider>
        </Provider>,
    );
};

describe('WSReceiver message dispatch', () => {
    let store: ReturnType<typeof makeStore>;

    beforeAll(() => {
        (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    });

    const setup = () => {
        store = makeStore();
        renderReceiver(store);
        act(() => {
            fireOpen();
        });
        return store;
    };

    it('sets status to RUNNING and clears node events on execution_start', () => {
        setup();
        act(() => {
            sendJson('execution_start', {});
        });
        const s = store.getState();
        expect(s.progress.status).toBe(statusEnum.RUNNING);
        expect(s.progress.node_events).toEqual([]);
    });

    it('sets status to FINISHED on execution_success and resets progress', () => {
        setup();
        store.dispatch(setStatus(statusEnum.RUNNING));
        act(() => {
            sendJson('execution_success', {});
        });
        const s = store.getState();
        expect(s.progress.status).toBe(statusEnum.FINISHED);
        expect(s.progress.value).toBe(-1);
    });

    it('adds executing node events with timestamps', () => {
        setup();
        store.dispatch(setStatus(statusEnum.RUNNING));
        act(() => {
            sendJson('executing', { node: '105:14' });
        });
        const s = store.getState();
        expect(s.progress.node_events.length).toBe(1);
        expect(s.progress.node_events[0].node).toBe('105:14');
        expect(s.progress.node_events[0].type).toBe('executing');
    });

    it('adds executed events and dispatches addResult', () => {
        setup();
        store.dispatch(setStatus(statusEnum.RUNNING));
        store.dispatch(setPrompt({ prompt_id: 'p1', tab_name: 'T2V' }));
        act(() => {
            sendJson('executed', {
                node: '16',
                prompt_id: 'p1',
                output: { images: ['out.png'] },
            });
        });
        const s = store.getState();
        expect(s.progress.node_events.length).toBe(1);
        expect(s.progress.node_events[0].type).toBe('executed');
        expect(s.tab.result.T2V['16']).toEqual({ images: ['out.png'] });
    });

    it('sets queue on status message', () => {
        setup();
        act(() => {
            sendJson('status', { status: { exec_info: { queue_remaining: 5 } } });
        });
        expect(store.getState().progress.queue).toBe(5);
    });

    it('sets ERROR status and message on execution_error', () => {
        setup();
        store.dispatch(setStatus(statusEnum.RUNNING));
        act(() => {
            sendJson('execution_error', { exception_message: 'Something broke' });
        });
        const s = store.getState();
        expect(s.progress.status).toBe(statusEnum.ERROR);
        expect(s.progress.status_message).toBe('Something broke');
    });

    it('sets INTERRUPTED status on execution_interrupted', () => {
        setup();
        store.dispatch(setStatus(statusEnum.RUNNING));
        act(() => {
            sendJson('execution_interrupted', {});
        });
        expect(store.getState().progress.status).toBe(statusEnum.INTERRUPTED);
    });

    it('ignores a stale execution_interrupted from a cancelled prompt so a restarted run keeps its state', () => {
        setup();
        // Run A is active.
        act(() => {
            store.dispatch(setPrompt({ prompt_id: 'A', tab_name: 'T2V' }));
            store.dispatch(setStatus(statusEnum.RUNNING));
        });
        act(() => {
            sendJson('execution_start', { prompt_id: 'A' });
        });

        // User cancels A on the client side (clears the prompt, marks
        // CANCELLED) and immediately restarts as B — before A is actually
        // cancelled on the server, which takes a few seconds.
        act(() => {
            store.dispatch(clearPrompt());
            store.dispatch(setStatus(statusEnum.CANCELLED));
            store.dispatch(setPrompt({ prompt_id: 'B', tab_name: 'T2V' }));
            store.dispatch(setStatus(statusEnum.WAITING));
        });

        // A's interruption arrives late. It must NOT clobber B's state.
        act(() => {
            sendJson('execution_interrupted', { prompt_id: 'A' });
        });

        // B's prompt entry survives → the interrupt button stays available.
        expect(Object.keys(store.getState().tab.prompt)).toEqual(['B']);
        // The stale event did not flip the status to INTERRUPTED.
        expect(store.getState().progress.status).toBe(statusEnum.WAITING);

        // B starts and completes; the result lands under the tab (not a
        // temporary key), so it is displayed and saved to history.
        act(() => {
            sendJson('execution_start', { prompt_id: 'B' });
        });
        act(() => {
            sendJson('executed', {
                node: '16',
                prompt_id: 'B',
                output: { images: ['out.png'] },
            });
        });
        act(() => {
            sendJson('execution_success', { prompt_id: 'B' });
        });

        const s = store.getState();
        expect(s.progress.status).toBe(statusEnum.FINISHED);
        expect(s.tab.result.T2V['16']).toEqual({ images: ['out.png'] });
    });

    it('drops a streamed text chunk instead of throwing out of the handler', async () => {
        setup();
        // What the P-H3 prompt upsampler puts on the socket every 100 ms while
        // it writes the caption: event 3, the node id length, the node id, and
        // the text decoded so far. The first chunk is usually empty or a single
        // character, which leaves the message at ten or eleven bytes. Read as a
        // preview header, that is a DataView past the end of the buffer, and the
        // page came down in the middle of the generation.
        // Awaited: `act` does not re-throw what the handler throws, it rejects
        // the thenable it returns, so an un-awaited call would not see it.
        await act(async () => {
            sendBinary(3, ...u32(2), 0x32, 0x35, 0x69);
        });
        expect(store.getState().preview.frames).toEqual([]);
    });

    it('decodes a preview frame and files it under the index it carries', async () => {
        const image = { frame: true } as unknown as ImageBitmap;
        const createImageBitmap = vi.fn(async () => image);
        vi.stubGlobal('createImageBitmap', createImageBitmap);
        setup();
        // A VideoHelperSuite latent preview: event 1, then `1`, `1`, the frame
        // index, the node id padded to 16 bytes, and the picture.
        await act(async () => {
            sendBinary(
                1,
                ...u32(1),
                ...u32(1),
                ...u32(3),
                ...new Array(16).fill(0x31),
                0xff,
                0xd8,
            );
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(createImageBitmap).toHaveBeenCalledOnce();
        expect(store.getState().preview.frames[3]).toBe(image);
        vi.unstubAllGlobals();
    });
});
