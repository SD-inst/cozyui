import '@testing-library/jest-dom/vitest';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { FormProvider, useForm } from 'react-hook-form';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { config } from '../../redux/config';
import { preview } from '../../redux/preview';
import { progress } from '../../redux/progress';
import { tab } from '../../redux/tab';
import { defaultValue, I18nContext } from '../../i18n/I18nContext';
import { polyglot } from '../../testUtils';
import {
    defaultValue as workflowTabsDefault,
    WorkflowTabsContext,
} from '../contexts/WorkflowTabsContext';
import { TabContext, TabContextValueType } from '../contexts/TabContext';
import { ArenaContext, ArenaContextType } from './arena/ArenaContext';
import { HistoryCard } from './HistoryCard';
import { markEnum, TaskResult } from './db';

/**
 * A row is a promise about its own shape, and an old row does not keep it:
 * `params` may be absent, or hold text this build never wrote. Reading it used
 * to be a bare `JSON.parse`, and one such row took the whole page down behind
 * the crash overlay — a history panel that cannot show a bad row is useless,
 * while a card that shows less is not.
 */
const row = (over: Partial<TaskResult> = {}): TaskResult => ({
    id: 7,
    timestamp: 1700000000000,
    duration: 1000,
    url: 'output/out-00001.png',
    node_id: '16',
    type: 'images',
    mark: markEnum.NONE,
    params: JSON.stringify({ tab: 'Wan', values: { prompt: 'a cat' } }),
    ...over,
});

const arena: ArenaContextType = {
    arenas: [],
    working: null,
    rosterIds: new Set<number>(),
    selectMode: false,
    openArenaId: null,
    toggleSelectMode: () => undefined,
    exitSelectMode: () => undefined,
    participantCount: 0,
    toggleParticipant: () => undefined,
    start: async () => undefined,
    openArena: () => undefined,
    closeArena: () => undefined,
    vote: async () => undefined,
    finishArena: async () => undefined,
    continueArena: async () => undefined,
    continueVoting: async () => undefined,
};

const store = configureStore({
    reducer: { progress, config, tab, preview },
    preloadedState: {
        config: {
            client_id: 'test',
            api: 'http://localhost:8188',
            tabs: {},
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
            node_events: [],
        },
        tab: {
            current_tab: 'Wan',
            api: {},
            prompt: {},
            params: { tab: '', values: {} },
            result: {},
            run: {},
            result_run: {},
        },
        preview: { frames: [], length: 0, rate: 0 },
    } as any,
    middleware: (gdm: any) => gdm({ serializableCheck: false }),
} as any);

const tabContext: TabContextValueType = {
    tab_name: 'Wan',
    api: 'Wan',
    handlers: {},
    setValue: () => undefined,
    handleCtrlEnter: () => undefined,
};

const Inner = ({ output }: { output: TaskResult }) => {
    const form = useForm();
    return (
        <TabContext.Provider value={tabContext}>
            <WorkflowTabsContext.Provider
                value={workflowTabsDefault}
            >
                <ArenaContext.Provider value={arena}>
                    <FormProvider {...form}>
                        <HistoryCard output={output} />
                    </FormProvider>
                </ArenaContext.Provider>
            </WorkflowTabsContext.Provider>
        </TabContext.Provider>
    );
};

const menuButton = () =>
    screen.getByRole('button', { name: 'History actions for result 7' });

const renderCard = (output: TaskResult) =>
    render(
        <Provider store={store}>
            <I18nContext.Provider
                value={{ ...defaultValue, polyglot, locale: 'en' }}
            >
                <Inner output={output} />
            </I18nContext.Provider>
        </Provider>,
    );

describe('HistoryCard', () => {
    it('renders a row that carries its parameters', () => {
        renderCard(row());
        expect(menuButton()).toBeInTheDocument();
        // Which tab the run belongs to is read out of its parameters, and the
        // header shows it.
        expect(screen.getByText('Wan')).toBeInTheDocument();
    });

    it.each([
        ['no parameters at all', undefined],
        ['empty parameters', ''],
        ['parameters that are not JSON', '{"tab":'],
        ['parameters of another shape', '"just a string"'],
    ])(
        'renders a row with %s instead of taking the page down',
        (_what, params) => {
            expect(() => renderCard(row({ params }))).not.toThrow();
            expect(menuButton()).toBeInTheDocument();
        },
    );

    it('shows the prompt an audio row was generated with', () => {
        renderCard(
            row({
                type: 'audio',
                params: JSON.stringify({
                    tab: 'Wan',
                    values: { prompt: 'a cat in the rain' },
                }),
            }),
        );
        expect(screen.getByText('a cat in the rain')).toBeInTheDocument();
    });

    it('renders an audio row whose parameters stop being an object halfway', () => {
        // The card reads `values.prompt` out of this text.
        expect(() =>
            renderCard(row({ type: 'audio', params: '{"values":' })),
        ).not.toThrow();
    });
});
