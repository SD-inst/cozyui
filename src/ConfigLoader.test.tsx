import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigLoader } from './ConfigLoader';
import { ObjectReloadButton } from './components/controls/ObjectReloadButton';
import { I18nContext } from './i18n/I18nContext';
import { config } from './redux/config';
import { polyglot } from './testUtils';

vi.mock('react-hot-toast', () => ({
    default: {
        success: () => {},
        error: () => {},
    },
}));

// The base the shipped `conf/config.json` declares, and the object_info URL
// built on it — the one request these tests count.
const API = '/cui';
const OBJECT_INFO_URL = `${API}/api/object_info`;

const jsonResponse = (body: unknown) => ({
    ok: true,
    status: 200,
    statusText: 'OK',
    json: async () => body,
});

// The slice's own initial state: `api` starts unset, which is what holds the
// object_info request back until the config that names the base has landed.
const makeStore = () => configureStore({ reducer: { config } });

/**
 * A window in which a request the app did not make would have arrived. The
 * faking below covers the clock alone, so real timers still run and the app
 * really is given these turns. A positive expectation never waits on this — it
 * uses `waitFor`, so a slow turn can only delay a count, never hide one.
 */
const settle = async () => {
    for (let turn = 0; turn < 5; turn++) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
    }
};

let visible = true;

/**
 * Report the tab hidden and then visible again — how a browser tells
 * react-query the user came back, which is the trigger that refetches a stale
 * query.
 */
const leaveAndReturnToTab = () => {
    for (const nowVisible of [false, true]) {
        visible = nowVisible;
        document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    }
};

let urls: string[];

const objectInfoFetches = () => urls.filter((url) => url === OBJECT_INFO_URL);

const renderLoader = () => {
    const store = makeStore();
    // Only `retry` differs from the app's client. The staleness under test is
    // the query's own option, and `refetchOnWindowFocus` is deliberately left
    // at its default `true` — it is the refresher that used to fire here.
    const client = new QueryClient({
        defaultOptions: { queries: { retry: 0 } },
    });
    return render(
        <I18nContext.Provider value={{ locale: 'en', polyglot }}>
            <QueryClientProvider client={client}>
                <Provider store={store}>
                    <ConfigLoader />
                    <ObjectReloadButton />
                </Provider>
            </QueryClientProvider>
        </I18nContext.Provider>,
    );
};

describe('ConfigLoader', () => {
    beforeEach(() => {
        urls = [];
        // Only the clock moves, so the app's own scheduling stays real; the
        // query's `staleTime` is measured against `Date.now()`.
        vi.useFakeTimers({ toFake: ['Date'] });
        Object.defineProperty(document, 'visibilityState', {
            configurable: true,
            get: () => (visible ? 'visible' : 'hidden'),
        });
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) => {
                urls.push(url);
                if (url === OBJECT_INFO_URL) {
                    return jsonResponse({ KSampler: {} });
                }
                if (url === 'conf/config.json') {
                    return jsonResponse({ tabs: {}, api: API });
                }
                return jsonResponse({});
            }),
        );
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        Reflect.deleteProperty(document, 'visibilityState');
    });

    it('loads object_info as the page loads', async () => {
        renderLoader();

        await waitFor(() => expect(objectInfoFetches()).toHaveLength(1));
    });

    it('never fetches object_info again on its own', async () => {
        renderLoader();
        await waitFor(() => expect(objectInfoFetches()).toHaveLength(1));

        // Past the hour a finite `staleTime` would have granted the cache, and
        // the user returns to the tab. react-query refetches a stale query on
        // this trigger — against a ComfyUI that starts on demand, that is a
        // server the user never asked to wake up.
        vi.advanceTimersByTime(24 * 60 * 60 * 1000);
        leaveAndReturnToTab();
        await settle();

        expect(objectInfoFetches()).toHaveLength(1);
    });

    it('fetches object_info when the reload button asks for it', async () => {
        renderLoader();
        await waitFor(() => expect(objectInfoFetches()).toHaveLength(1));

        // The manual refresh must have survived switching the automatic ones
        // off: an invalidation is a request the user made.
        fireEvent.click(screen.getByRole('button'));

        await waitFor(() => expect(objectInfoFetches()).toHaveLength(2));
    });
});
