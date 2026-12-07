import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { configureStore } from '@reduxjs/toolkit';
import { ReactNode } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { Provider } from 'react-redux';
import toast from 'react-hot-toast';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nContext, defaultValue } from '../../i18n/I18nContext';
import { polyglot } from '../../testUtils';
import { chat } from '../../redux/chat';
import { config } from '../../redux/config';
import { TabContext, TabContextValueType } from '../contexts/TabContext';
import { db } from '../history/db';
import { useSaveSession } from './useSaveSession';

const apiUrl = 'http://localhost:8188';
const tab = 'T2V';

const file = (name: string) =>
    new File(['bytes'], name, { type: 'image/png' });

const makeStore = () =>
    configureStore({
        reducer: { config, chat },
        preloadedState: {
            config: {
                client_id: 'test',
                api: apiUrl,
                tabs: {},
                object_info: {},
                loaded: [true, true] as [boolean, boolean],
            },
            chat: { nonce: {} },
        } as any,
        middleware: (gdm: any) => gdm({ serializableCheck: false }),
    } as any);

const renderSave = (values: Record<string, any>) => {
    const store = makeStore();
    const ctx: TabContextValueType = {
        tab_name: tab,
        api: tab,
        handlers: {},
        setValue: () => {},
        handleCtrlEnter: () => {},
    };
    const Wrapper = ({ children }: { children: ReactNode }) => {
        const form = useForm({ defaultValues: values });
        return (
            <Provider store={store}>
                <I18nContext.Provider
                    value={{ ...defaultValue, polyglot, locale: 'en' }}
                >
                    <TabContext.Provider value={ctx}>
                        <FormProvider {...form}>{children}</FormProvider>
                    </TabContext.Provider>
                </I18nContext.Provider>
            </Provider>
        );
    };
    return renderHook(() => useSaveSession(), { wrapper: Wrapper });
};

describe('useSaveSession media backup', () => {
    beforeEach(async () => {
        await db.sessions.clear();
        await db.sessionFiles.clear();
        await db.uploads.clear();
        await db.uploadAliases.clear();
        await db.formState.clear();
        await db.chatLogs.clear();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const save = async (values: Record<string, any>) => {
        const { result } = renderSave(values);
        await act(async () => {
            await result.current.save();
        });
    };

    // The server's input folder is not durable, so a session whose backup asked
    // the server for the bytes lost every file the folder had already dropped —
    // while the very next page refresh re-uploaded them from the local store.
    it('stores a file the server has already lost, from the local copy', async () => {
        await db.uploads.put({
            id: '1700000001000_cat.png',
            filename: '1700000001000_cat.png',
            file: file('cat.png'),
            size: 'bytes'.length,
            lastUsedAt: Date.now(),
        });
        const fetchMock = vi.fn(() => Promise.resolve({ ok: false, status: 404 }));
        vi.stubGlobal('fetch', fetchMock);
        const errorSpy = vi.spyOn(toast, 'error').mockImplementation(() => '');

        await save({ prompt: 'a cat', image: '1700000001000_cat.png' });

        const stored = await db.sessionFiles.toArray();
        expect(stored.map((f) => f.filename)).toEqual([
            '1700000001000_cat.png',
        ]);
        // Nothing was downloaded, and nothing was reported lost.
        expect(fetchMock).not.toHaveBeenCalled();
        expect(errorSpy).not.toHaveBeenCalled();
        // The session record is the one holding it.
        expect(await db.sessions.count()).toBe(1);
    });

    it('still tells the user about a file neither side has', async () => {
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: false, status: 404 })));
        const errorSpy = vi.spyOn(toast, 'error').mockImplementation(() => '');

        await save({ prompt: 'a cat', image: '1700000001100_gone.png' });

        expect(await db.sessionFiles.count()).toBe(0);
        await waitFor(() =>
            expect(errorSpy.mock.calls.flat().join(' ')).toContain(
                '1700000001100_gone.png',
            ),
        );
    });

    it('downloads a file the store has never seen', async () => {
        const fetchMock = vi.fn(() =>
            Promise.resolve({
                ok: true,
                status: 200,
                blob: () => Promise.resolve(new Blob(['bytes'])),
            }),
        );
        vi.stubGlobal('fetch', fetchMock);
        const errorSpy = vi.spyOn(toast, 'error').mockImplementation(() => '');

        await save({ prompt: 'a cat', image: '1700000001200_cat.png' });

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect((await db.sessionFiles.toArray()).map((f) => f.filename)).toEqual(
            ['1700000001200_cat.png'],
        );
        expect(errorSpy).not.toHaveBeenCalled();
    });
});
