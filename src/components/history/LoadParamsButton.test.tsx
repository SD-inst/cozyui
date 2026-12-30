import '@testing-library/jest-dom/vitest';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { fireEvent, render, screen } from '@testing-library/react';
import toast from 'react-hot-toast';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../../redux/config';
import { preview } from '../../redux/preview';
import { progress } from '../../redux/progress';
import { actionEnum, tab } from '../../redux/tab';
import { defaultValue, I18nContext } from '../../i18n/I18nContext';
import { polyglot } from '../../testUtils';
import { LoadParamsButton } from './LoadParamsButton';

/**
 * What the button does with a row's parameters, including the ones it should
 * not believe: parameters are a stored string, and a row outlives the build
 * that wrote it. Throwing out of a click handler is how a history row used to
 * take the page down; the button answers with a notice instead.
 */
const makeStore = () =>
    configureStore({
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

const renderButton = (store: ReturnType<typeof makeStore>, params?: string) =>
    render(
        <Provider store={store}>
            <I18nContext.Provider
                value={{ ...defaultValue, polyglot, locale: 'en' }}
            >
                <LoadParamsButton params={params} />
            </I18nContext.Provider>
        </Provider>,
    );

const button = () => screen.getByRole('button');

let toastError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
    toastError = vi.spyOn(toast, 'error').mockImplementation(() => '');
});

describe('LoadParamsButton', () => {
    it('restores the parameters a row carries', () => {
        const store = makeStore();
        renderButton(store, JSON.stringify({ tab: 'Hunyuan', values: {} }));

        fireEvent.click(button());

        expect(store.getState().tab.params.action).toBe(
            actionEnum.RESTORE_HISTORY,
        );
        expect(store.getState().tab.current_tab).toBe('Hunyuan');
        expect(toastError).not.toHaveBeenCalled();
    });

    it.each([
        ['parameters that are not JSON', '{"tab":'],
        ['parameters of another shape', '"Wan"'],
    ])('refuses %s and says so', (_what, params) => {
        const store = makeStore();
        renderButton(store, params);

        fireEvent.click(button());

        expect(toastError).toHaveBeenCalledWith(
            polyglot.t('toasts.bad_params'),
        );
        expect(store.getState().tab.params.action).toBeUndefined();
    });

    it('is dead for a row that carries no parameters', () => {
        renderButton(makeStore(), undefined);
        expect(button()).toBeDisabled();
    });
});
