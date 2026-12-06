import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import { FormProvider, useForm } from 'react-hook-form';
import type { UseFormReturn } from 'react-hook-form';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { polyglot } from '../../testUtils';
import { I18nContext, defaultValue } from '../../i18n/I18nContext';
import { MiniMaxH3CustomResolution } from './MiniMaxH3CustomResolution';
import { UseResolutionButton } from './UseResolutionButton';
import { TabContext, TabContextValueType } from '../contexts/TabContext';

// Mock useFileResolution to return a known size without actual decoding.
vi.mock('../../hooks/useFileResolution', () => ({
    useFileResolution: () => ({ width: 1920, height: 1088 }),
}));
vi.mock('react-hot-toast', () => ({
    default: { success: vi.fn(), error: vi.fn() },
}));

const makeCtx = (tabName = 'MiniMax H3 I2V'): TabContextValueType => ({
    tab_name: tabName,
    api: tabName,
    handlers: {},
    setValue: () => {},
    handleCtrlEnter: () => {},
});

const Harness = ({ onForm }: { onForm?: (f: UseFormReturn<any>) => void }) => {
    const form = useForm({
        defaultValues: {
            custom_resolution: { enabled: false, width: 864, height: 480 },
        },
    });
    onForm?.(form as UseFormReturn<any>);

    return (
        <TabContext.Provider value={makeCtx()}>
            <I18nContext.Provider value={{ ...defaultValue, polyglot, locale: 'en' }}>
                <FormProvider {...form}>
                    <MiniMaxH3CustomResolution />
                    <UseResolutionButton name='first_frame' />
                </FormProvider>
            </I18nContext.Provider>
        </TabContext.Provider>
    );
};

describe('UseResolutionButton', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('shows the button while the custom-resolution toggle is off', () => {
        render(<Harness />);
        const button = screen.getByRole('button', { name: /use resolution/i });
        expect(button).toBeInTheDocument();
    });

    it('clicking the button enables custom resolution and keeps the picked size', async () => {
        let form: UseFormReturn<any> | undefined;
        render(<Harness onForm={(f) => { form = f; }} />);

        const button = screen.getByRole('button', { name: /use resolution/i });
        
        // Toggle is off initially.
        expect(form!.getValues('custom_resolution.enabled')).toBe(false);

        fireEvent.click(button);

        // After clicking, the toggle is on and the size is kept (not overwritten by WidthHeight defaults).
        await waitFor(() => {
            expect(form!.getValues('custom_resolution.enabled')).toBe(true);
        });
        
        // The snapped size (1920×1088) should be preserved, not the defaults (864×480).
        expect(form!.getValues('custom_resolution.width')).toBe(1920);
        expect(form!.getValues('custom_resolution.height')).toBe(1088);

        // The click confirms with a toast naming the applied size.
        expect(toast.success).toHaveBeenCalledWith(
            'resolution applied: 1920×1088',
        );
    });
});