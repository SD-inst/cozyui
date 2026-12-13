import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { FormProvider, useForm } from 'react-hook-form';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../../redux/config';
import { preview } from '../../redux/preview';
import { progress } from '../../redux/progress';
import { tab } from '../../redux/tab';
import { defaultValue, I18nContext } from '../../i18n/I18nContext';
import { polyglot } from '../../testUtils';
import { receiverType } from '../contexts/WorkflowTabsContext';
import { TabContext, TabContextValueType } from '../contexts/TabContext';
import { WorkflowTabsContext } from '../contexts/WorkflowTabsContext';
import { SendResultButton } from './SendResultButton';

// The file the result is copied to the target tab's input folder as. Which
// name it is sent under is what these tests are about, not the upload.
vi.mock('../../utils/uploadStore', () => ({
    uploadInputFile: () => Promise.resolve({ name: 'sent.png' }),
}));

vi.mock('../../hooks/useApiURL', () => ({
    useApiURL: () => 'http://localhost:8188',
}));

const SOURCE_TAB = 'Src';
const TARGET_TAB = 'Dst';

const makeStore = () =>
    configureStore({
        reducer: { progress, config, tab, preview },
        preloadedState: {
            config: {
                client_id: 'test',
                api: 'http://localhost:8188',
                tabs: {
                    [SOURCE_TAB]: {
                        api: 'api/src.json',
                        controls: {},
                        result: { id: '18', type: 'images' },
                    },
                },
                object_info: {},
                tab_visibility: { show_only: [], hide_only: [] },
                loaded: [true, true] as [boolean, boolean],
            },
            progress: {
                min: 0,
                max: 0,
                value: -1,
                current_node: '',
                queue: 0,
                status: 'IDLE',
                status_message: '',
                start_ts: 0,
                end_ts: 0,
                connected: true,
                node_events: [] as any[],
            },
            tab: {
                current_tab: SOURCE_TAB,
                api: {},
                prompt: {},
                params: { tab: '', values: {} },
                result: {
                    [SOURCE_TAB]: {
                        '18': {
                            images: [
                                {
                                    filename: 'out.png',
                                    subfolder: '',
                                    type: 'original',
                                    url: '/view?filename=out.png',
                                },
                            ],
                        },
                    },
                },
                run: {},
                result_run: {},
            },
            preview: { frames: [], length: 0, rate: 0 },
        } as any,
        middleware: (gdm: any) => gdm({ serializableCheck: false }),
    } as any);

const renderButton = (store: ReturnType<typeof makeStore>, receivers: receiverType) => {
    const ctx: TabContextValueType = {
        tab_name: SOURCE_TAB,
        api: SOURCE_TAB,
        handlers: {},
        setValue: () => {},
        handleCtrlEnter: () => {},
    };
    const Inner = () => {
        const form = useForm({ defaultValues: { prompt: 'keep me' } });
        return (
            <TabContext.Provider value={ctx}>
                <WorkflowTabsContext.Provider
                    value={{ ...WorkflowTabsDefault, receivers }}
                >
                    <FormProvider {...form}>
                        <SendResultButton targetTab={TARGET_TAB} label='send_back' />
                    </FormProvider>
                </WorkflowTabsContext.Provider>
            </TabContext.Provider>
        );
    };
    return render(
        <Provider store={store}>
            <I18nContext.Provider
                value={{ ...defaultValue, polyglot, locale: 'en' }}
            >
                <Inner />
            </I18nContext.Provider>
        </Provider>,
    );
};

const WorkflowTabsDefault = {
    workflowTabs: [SOURCE_TAB, TARGET_TAB],
    workflowTabGroups: {},
    receivers: {},
    setWorkflowTabs: () => {},
    setWorkflowTabGroups: () => {},
    setReceivers: () => {},
    resetTabOrder: () => {},
    setResetTabOrder: () => {},
};

const sendBackButton = () => {
    const btn = screen
        .getAllByRole('button')
        .find((b) => /send back/i.test(b.textContent || ''));
    if (!btn) {
        throw new Error('no send-back button rendered');
    }
    return btn;
};

describe('SendResultButton sending straight to one tab', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve({
                    blob: () => Promise.resolve(new Blob(['x'], { type: 'image/png' })),
                }),
            ),
        );
    });

    const send = async (receivers: receiverType) => {
        const store = makeStore();
        renderButton(store, receivers);
        fireEvent.click(sendBackButton());
        await waitFor(() =>
            expect(store.getState().tab.params.values).toEqual(expect.anything()),
        );
        return {
            values: store.getState().tab.params.values,
            target: store.getState().tab.current_tab,
        };
    };

    it('restores under the field the target declares as its receiver', async () => {
        // The receiver name is the form field of the target tab, and the
        // restore drops a key the target knows nothing about — sending this
        // under a default name was a click that did nothing at all.
        const { values, target } = await send({
            [TARGET_TAB]: [{ name: 'images', acceptedTypes: 'images' }],
        });
        expect(values).toEqual({ images: 'sent.png' });
        expect(target).toBe(TARGET_TAB);
    });

    it('keeps working for a target whose receiver is named image', async () => {
        const { values } = await send({
            [TARGET_TAB]: [{ name: 'image', acceptedTypes: 'images' }],
        });
        expect(values).toEqual({ image: 'sent.png' });
    });

    it('picks the receiver that takes this result type', async () => {
        const { values } = await send({
            [TARGET_TAB]: [
                { name: 'audio', acceptedTypes: 'audio' },
                { name: 'images', acceptedTypes: ['images', 'gifs'] },
            ],
        });
        expect(values).toEqual({ images: 'sent.png' });
    });

    it('falls back to the default field when the target declares no receiver', async () => {
        const { values } = await send({});
        expect(values).toEqual({ image: 'sent.png' });
    });
});
