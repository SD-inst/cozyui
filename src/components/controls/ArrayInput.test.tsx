import '@testing-library/jest-dom/vitest';
import { useEffect } from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { Box, SxProps } from '@mui/material';
import { Controller, FormProvider, useForm } from 'react-hook-form';
import type { Control } from 'react-hook-form';
import { describe, expect, it, vi } from 'vitest';
import { polyglot } from '../../testUtils';

import { ArrayInput } from './ArrayInput';
import { TabContext, TabContextValueType } from '../contexts/TabContext';
import { hasRegisteredField } from '../../utils/registeredFields';
import { I18nContext, defaultValue } from '../../i18n/I18nContext';

// flip-toolkit uses matchMedia for responsive behavior.
window.matchMedia = vi.fn().mockReturnValue({
    matches: false,
    media: '',
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
});

// The compact-mode ArrayInput wires in storage/network hooks that are
// irrelevant to the name-remapping behaviour under test.
vi.mock('../../hooks/useApiURL', () => ({
    useApiURL: () => 'http://localhost:8188',
}));
vi.mock('../../hooks/useReuploadLost', () => ({
    useReuploadLost: () => () => {},
}));
vi.mock('react-hot-toast', () => ({
    default: { error: vi.fn() },
}));
// The compact picker uploads every picked file before appending it; the upload
// itself is not what these tests are about.
vi.mock('../../utils/uploadStore', () => ({
    uploadInputFile: vi.fn(async (file: File) => ({
        name: 'up_' + file.name,
        file,
    })),
}));
// Compact mode gates its paste listener on the active tab; keep the real
// TabContext (the harness renders its Provider) but stub the redux-backed hook.
vi.mock(
    '../contexts/TabContext',
    async (importOriginal) => {
        const actual =
            await importOriginal<
                typeof import('../contexts/TabContext')
            >();
        return { ...actual, useIsCurrentTab: () => true };
    },
);

let control: Control | undefined;

const makeCtx = (tabName = 'T2V'): TabContextValueType => ({
    tab_name: tabName,
    api: tabName,
    handlers: {},
    setValue: () => {},
    handleCtrlEnter: () => {},
});

// ============================================================================
// Compact-mode controls dialog tests (existing + additions)
// ============================================================================

const Harness = ({
    min = 0,
    max = -1,
    sx,
    listMode = false,
    defaultValues,
}: {
    min?: number;
    max?: number;
    sx?: SxProps;
    listMode?: boolean;
    defaultValues?: Record<string, any>;
}) => {
    const form = useForm({
        defaultValues:
            defaultValues ?? {
                ref_videos: [
                    { video: 'test.mp4', no_audio: false, trim: 0, last: false },
                ],
            },
    });
    useEffect(() => {
        control = form.control as unknown as Control;
    }, [form.control]);

    const ctx = makeCtx('R2V');

    return (
        <TabContext.Provider value={ctx}>
            <I18nContext.Provider
                value={{ ...defaultValue, polyglot, locale: 'en' }}
            >
                <FormProvider {...form}>
                    <ArrayInput
                        name='ref_videos'
                        keyField='video'
                        min={min}
                        max={max}
                        sx={sx}
                        listMode={listMode}
                        newValue={{
                            video: '',
                            no_audio: false,
                            trim: 0,
                            last: false,
                        }}
                    >
                        <input name='video' />
                        <Controller
                            name='no_audio'
                            render={() => <input aria-label='no_audio' />}
                        />
                        <Box>
                            <Controller
                                name='trim'
                                render={({ field }) => (
                                    <input {...field} aria-label='trim' />
                                )}
                            />
                            <Controller
                                name='last'
                                render={({ field }) => (
                                    <input {...field} aria-label='last' />
                                )}
                            />
                        </Box>
                    </ArrayInput>
                </FormProvider>
            </I18nContext.Provider>
        </TabContext.Provider>
    );
};

describe('ArrayInput compact-mode controls dialog', () => {
    it('remaps nested controls to per-item fields, not top-level fields', async () => {
        render(<Harness />);

        // Open the per-item controls dialog by clicking the numbered badge.
        fireEvent.click(screen.getByText('1'));

        await waitFor(() => {
            expect(hasRegisteredField(control, 'ref_videos.0.trim')).toBe(true);
        });

        // Before the fix these mounted as bogus top-level form fields
        // (`trim` / `last`), which triggered "Missing API bindings".
        expect(hasRegisteredField(control, 'trim')).toBe(false);
        expect(hasRegisteredField(control, 'last')).toBe(false);
        // The direct (unwrapped) child stays correctly nested as before.
        expect(hasRegisteredField(control, 'no_audio')).toBe(false);
        expect(hasRegisteredField(control, 'ref_videos.0.no_audio')).toBe(true);
    });

    it('swallows the implicit form submission of Enter in a dialog field', async () => {
        render(<Harness />);

        fireEvent.click(screen.getByText('1'));

        await waitFor(() => {
            expect(hasRegisteredField(control, 'ref_videos.0.trim')).toBe(true);
        });

        // The dialog wraps its controls in a real <form>, for the `& > *`
        // spacing only. Enter in such a field is an implicit submission — and
        // when the dialog holds a single text field (a character name), the
        // spec tells the browser to submit it, which reloaded the whole page.
        // The dialog is portaled, so the form is not under the container.
        const form = document.querySelector('form');
        expect(form).not.toBeNull();
        // fireEvent returns false only when the handler prevented the default.
        expect(fireEvent.submit(form!)).toBe(false);
    });

    it('shows the correct item number in the dialog title', () => {
        render(<Harness />);

        fireEvent.click(screen.getByText('1'));

        // Title should contain "reference videos — 1"
        const title = screen.getByRole('heading');
        expect(title.textContent).toContain('1');
    });

    it('removes the item when clicking Remove in the dialog', async () => {
        render(<Harness />);

        fireEvent.click(screen.getByText('1'));

        // Find and click the Remove button in the dialog.
        const removeBtn = screen.getByRole('button', { name: /remove/i });
        fireEvent.click(removeBtn);

        await waitFor(() => {
            expect(screen.queryByRole('heading')).toBeNull();
        });
    });

    it('closes the dialog without removing the item', async () => {
        render(<Harness />);

        fireEvent.click(screen.getByText('1'));

        const closeBtn = screen.getByRole('button', { name: /close/i });
        fireEvent.click(closeBtn);

        await waitFor(() => {
            expect(screen.queryByRole('heading')).not.toBeInTheDocument();
        });
    });

    it('hides the add button when max is reached', () => {
        render(
            <Harness
                max={1}
                defaultValues={{
                    ref_videos: [{ video: 'test.mp4', no_audio: false, trim: 0, last: false }],
                }}
            />,
        );

        // The add button renders the MUI Add icon; when at max it is absent.
        const addIcon = document.querySelector('[d^="M19 13"]');
        expect(addIcon).toBeNull();
    });

    it('shows the add button when below max', () => {
        render(
            <Harness
                max={5}
                defaultValues={{
                    ref_videos: [{ video: 'test.mp4', no_audio: false, trim: 0, last: false }],
                }}
            />,
        );

        // The add button renders an MUI Add icon.
        // MUI's Add icon has path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"
        const addBtn = document.querySelector('[d*="M19 13"]');
        expect(addBtn).not.toBeNull();
    });

    it('registers universal skip/skip_chat fields per item, not top-level', async () => {
        render(<Harness />);

        fireEvent.click(screen.getByText('1'));

        await waitFor(() => {
            expect(hasRegisteredField(control, 'ref_videos.0.skip')).toBe(true);
        });
        expect(hasRegisteredField(control, 'ref_videos.0.skip_chat')).toBe(true);
        // The universal toggles are nested per-item, never top-level.
        expect(hasRegisteredField(control, 'skip')).toBe(false);
        expect(hasRegisteredField(control, 'skip_chat')).toBe(false);
    });
});

// ============================================================================
// Reset button tests
// ============================================================================

describe('ArrayInput reset button', () => {
    const twoVideos = {
        ref_videos: [
            { video: 'a.mp4', no_audio: false, trim: 0, last: false },
            { video: 'b.mp4', no_audio: false, trim: 0, last: false },
        ],
    };

    it('clears all items after confirming the reset', async () => {
        render(<Harness defaultValues={twoVideos} />);

        const resetBtn = screen.getByRole('button', { name: 'Reset array' });
        fireEvent.click(resetBtn);

        // The confirmation dialog opens.
        expect(screen.getByRole('dialog')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'OK' }));

        await waitFor(() => {
            // All items are gone, so the per-item index badges disappear.
            expect(screen.queryByText('1')).toBeNull();
            expect(screen.queryByText('2')).toBeNull();
        });
    });

    it('does not clear the items when the reset is cancelled', () => {
        render(<Harness defaultValues={twoVideos} />);

        fireEvent.click(screen.getByRole('button', { name: 'Reset array' }));
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(screen.getByText('1')).toBeInTheDocument();
        expect(screen.getByText('2')).toBeInTheDocument();
    });

    it('hides the reset button when the array is already at min', () => {
        render(<Harness min={2} defaultValues={twoVideos} />);

        // At the minimum there is nothing to clear, so the button is absent.
        expect(
            screen.queryByRole('button', { name: 'Reset array' }),
        ).toBeNull();
    });

    it('refills to exactly the minimum after clearing, not past it', async () => {
        let formRef: any;
        const HarnessFloor = () => {
            const form = useForm({ defaultValues: twoVideos });
            useEffect(() => {
                formRef = form;
            }, [form]);

            const ctx = makeCtx('R2V');

            return (
                <TabContext.Provider value={ctx}>
                    <I18nContext.Provider
                        value={{ ...defaultValue, polyglot, locale: 'en' }}
                    >
                        <FormProvider {...form}>
                            <ArrayInput
                                name='ref_videos'
                                keyField='video'
                                min={1}
                                max={9}
                                newValue={{
                                    video: '',
                                    no_audio: false,
                                    trim: 0,
                                    last: false,
                                }}
                            >
                                <input name='video' />
                            </ArrayInput>
                        </FormProvider>
                    </I18nContext.Provider>
                </TabContext.Provider>
            );
        };

        render(<HarnessFloor />);

        fireEvent.click(screen.getByRole('button', { name: 'Reset array' }));
        fireEvent.click(screen.getByRole('button', { name: 'OK' }));

        await waitFor(() => {
            const values = formRef?.getValues('ref_videos') as any[];
            expect(values?.length).toBe(1);
        });
        // The floor is re-checked on later renders too; the watched value lags
        // the field array by a render, so a second pass must not add another
        // empty slot on top of the one it just appended.
        await new Promise((r) => setTimeout(r, 50));
        expect((formRef.getValues('ref_videos') as any[]).length).toBe(1);
    });
});

// ============================================================================
// List-mode tests
// ============================================================================

describe('ArrayInput list mode', () => {
    it('renders items with index numbers', () => {
        const HarnessList = () => {
            const form = useForm({
                defaultValues: {
                    ref_images: [
                        { image: 'a.png', trim: 0 },
                        { image: 'b.png', trim: 0 },
                    ],
                },
            });
            useEffect(() => {
                control = form.control as unknown as Control;
            }, [form.control]);

            const ctx = makeCtx('T2V');

            return (
                <TabContext.Provider value={ctx}>
                    <I18nContext.Provider
                        value={{ ...defaultValue, polyglot, locale: 'en' }}
                    >
                        <FormProvider {...form}>
                            <ArrayInput
                                name='ref_images'
                                keyField='image'
                                listMode
                                newValue={{ image: '', trim: 0 }}
                            >
                                <input name='image' />
                                <Controller
                                    name='trim'
                                    render={({ field }) => (
                                        <input {...field} aria-label='trim' />
                                    )}
                                />
                            </ArrayInput>
                        </FormProvider>
                    </I18nContext.Provider>
                </TabContext.Provider>
            );
        };

        render(<HarnessList />);

        // Each item should display its 1-based index number.
        expect(screen.getByText('1')).toBeInTheDocument();
        expect(screen.getByText('2')).toBeInTheDocument();
    });

    it('remaps field names to array indices in list mode', async () => {
        const HarnessList = () => {
            const form = useForm({
                defaultValues: {
                    ref_images: [
                        { image: 'a.png', trim: 0 },
                    ],
                },
            });
            useEffect(() => {
                control = form.control as unknown as Control;
            }, [form.control]);

            const ctx = makeCtx('T2V');

            return (
                <TabContext.Provider value={ctx}>
                    <I18nContext.Provider
                        value={{ ...defaultValue, polyglot, locale: 'en' }}
                    >
                        <FormProvider {...form}>
                            <ArrayInput
                                name='ref_images'
                                keyField='image'
                                listMode
                                newValue={{ image: '', trim: 0 }}
                            >
                                <input name='image' />
                                <Controller
                                    name='trim'
                                    render={({ field }) => (
                                        <input {...field} aria-label='trim' />
                                    )}
                                />
                            </ArrayInput>
                        </FormProvider>
                    </I18nContext.Provider>
                </TabContext.Provider>
            );
        };

        render(<HarnessList />);

        await waitFor(() => {
            expect(hasRegisteredField(control, 'ref_images.0.trim')).toBe(true);
        });

        // Top-level `trim` should NOT be registered.
        expect(hasRegisteredField(control, 'trim')).toBe(false);
    });

    it('shows the add button when below max', () => {
        const HarnessList = () => {
            const form = useForm({
                defaultValues: {
                    ref_images: [{ image: 'a.png' }],
                },
            });
            const ctx = makeCtx('T2V');

            return (
                <TabContext.Provider value={ctx}>
                    <I18nContext.Provider
                        value={{ ...defaultValue, polyglot, locale: 'en' }}
                    >
                        <FormProvider {...form}>
                            <ArrayInput
                                name='ref_images'
                                keyField='image'
                                listMode
                                max={5}
                                newValue={{ image: '' }}
                            >
                                <input name='image' />
                            </ArrayInput>
                        </FormProvider>
                    </I18nContext.Provider>
                </TabContext.Provider>
            );
        };

        render(<HarnessList />);

        // The add button renders the MUI Add icon.
        expect(document.querySelector('[d^="M19 13"]')).not.toBeNull();
    });

    it('hides the add button when at max', () => {
        const HarnessList = () => {
            const form = useForm({
                defaultValues: {
                    ref_images: [
                        { image: 'a.png' },
                        { image: 'b.png' },
                    ],
                },
            });
            const ctx = makeCtx('T2V');

            return (
                <TabContext.Provider value={ctx}>
                    <I18nContext.Provider
                        value={{ ...defaultValue, polyglot, locale: 'en' }}
                    >
                        <FormProvider {...form}>
                            <ArrayInput
                                name='ref_images'
                                keyField='image'
                                listMode
                                max={2}
                                newValue={{ image: '' }}
                            >
                                <input name='image' />
                            </ArrayInput>
                        </FormProvider>
                    </I18nContext.Provider>
                </TabContext.Provider>
            );
        };

        render(<HarnessList />);

        // At max the add button (MUI Add icon) is not rendered.
        expect(document.querySelector('[d^="M19 13"]')).toBeNull();
    });
});

// ============================================================================
// Min/max constraint tests
// ============================================================================

describe('ArrayInput min/max constraints', () => {
    it('auto-appends items to meet min', async () => {
        const HarnessMin = () => {
            const form = useForm({
                defaultValues: { ref_images: [] },
            });
            useEffect(() => {
                control = form.control as unknown as Control;
            }, [form.control]);

            const ctx = makeCtx('T2V');

            return (
                <TabContext.Provider value={ctx}>
                    <I18nContext.Provider
                        value={{ ...defaultValue, polyglot, locale: 'en' }}
                    >
                        <FormProvider {...form}>
                            <ArrayInput
                                name='ref_images'
                                keyField='image'
                                listMode
                                min={2}
                                newValue={{ image: '' }}
                            >
                                <input name='image' />
                            </ArrayInput>
                        </FormProvider>
                    </I18nContext.Provider>
                </TabContext.Provider>
            );
        };

        render(<HarnessMin />);

        await waitFor(() => {
            // Should auto-append 2 items.
            expect(screen.getByText('1')).toBeInTheDocument();
            expect(screen.getByText('2')).toBeInTheDocument();
        });
    });

    it('does not remove below min via delete button', () => {
        const HarnessMin = () => {
            const form = useForm({
                defaultValues: {
                    ref_images: [
                        { image: 'a.png' },
                        { image: 'b.png' },
                    ],
                },
            });
            const ctx = makeCtx('T2V');

            return (
                <TabContext.Provider value={ctx}>
                    <I18nContext.Provider
                        value={{ ...defaultValue, polyglot, locale: 'en' }}
                    >
                        <FormProvider {...form}>
                            <ArrayInput
                                name='ref_images'
                                keyField='image'
                                listMode
                                min={2}
                                newValue={{ image: '' }}
                            >
                                <input name='image' />
                            </ArrayInput>
                        </FormProvider>
                    </I18nContext.Provider>
                </TabContext.Provider>
            );
        };

        render(<HarnessMin />);

        // DeleteArrayInputButton returns null when value.length <= min,
        // so no Close icon renders and both items stay.
        expect(document.querySelector('[d^="M19 6.41"]')).toBeNull();
        expect(screen.getByText('1')).toBeInTheDocument();
        expect(screen.getByText('2')).toBeInTheDocument();
    });

    it('allows removal when above min', async () => {
        const HarnessAboveMin = () => {
            const form = useForm({
                defaultValues: {
                    ref_images: [
                        { image: 'a.png' },
                        { image: 'b.png' },
                        { image: 'c.png' },
                    ],
                },
            });
            const ctx = makeCtx('T2V');

            return (
                <TabContext.Provider value={ctx}>
                    <I18nContext.Provider
                        value={{ ...defaultValue, polyglot, locale: 'en' }}
                    >
                        <FormProvider {...form}>
                            <ArrayInput
                                name='ref_images'
                                keyField='image'
                                listMode
                                min={1}
                                newValue={{ image: '' }}
                            >
                                <input name='image' />
                            </ArrayInput>
                        </FormProvider>
                    </I18nContext.Provider>
                </TabContext.Provider>
            );
        };

        render(<HarnessAboveMin />);

        // With min=1 and 3 items, the delete button (Close icon) renders;
        // clicking it removes the first item and renumbers the rest.
        const closeBtn = document
            .querySelector('[d^="M19 6.41"]')
            ?.closest('button');
        expect(closeBtn).toBeTruthy();
        fireEvent.click(closeBtn!);

        await waitFor(() => {
            expect(screen.queryByText('3')).toBeNull();
            expect(screen.getByText('1')).toBeInTheDocument();
            expect(screen.getByText('2')).toBeInTheDocument();
        });
    });
});

// ============================================================================
// Move button visibility tests
// ============================================================================

describe('ArrayInput move buttons', () => {
    it('hides move-up for the first item and move-down for the last', () => {
        const HarnessMove = () => {
            const form = useForm({
                defaultValues: {
                    ref_images: [
                        { image: 'a.png' },
                        { image: 'b.png' },
                    ],
                },
            });
            const ctx = makeCtx('T2V');

            return (
                <TabContext.Provider value={ctx}>
                    <I18nContext.Provider
                        value={{ ...defaultValue, polyglot, locale: 'en' }}
                    >
                        <FormProvider {...form}>
                            <ArrayInput
                                name='ref_images'
                                keyField='image'
                                listMode
                                newValue={{ image: '' }}
                            >
                                <input name='image' />
                            </ArrayInput>
                        </FormProvider>
                    </I18nContext.Provider>
                </TabContext.Provider>
            );
        };

        render(<HarnessMove />);

        // MoveArrayInputButton returns null for up at index 0 and down at
        // the last index: with 2 items there is exactly one ArrowUpward
        // (item 2) and one ArrowDownward (item 1).
        expect(document.querySelectorAll('[d^="m4 12"]')).toHaveLength(1);
        expect(document.querySelectorAll('[d^="m20 12"]')).toHaveLength(1);
    });
});

// ============================================================================
// Receiver field tests
// ============================================================================

describe('ArrayInput receiver fields', () => {
    it('propagates receiver value to items without a target field', async () => {
        let formRef: any;
        const HarnessReceiver = () => {
            const form = useForm({
                defaultValues: {
                    ref_images: [{ image: 'a.png' }],
                    sent_value: 'from_receivers',
                },
            });
            useEffect(() => {
                formRef = form;
            }, [form]);

            const ctx = makeCtx('T2V');

            return (
                <TabContext.Provider value={ctx}>
                    <I18nContext.Provider
                        value={{ ...defaultValue, polyglot, locale: 'en' }}
                    >
                        <FormProvider {...form}>
                            <ArrayInput
                                name='ref_images'
                                keyField='image'
                                listMode
                                receiverFieldName='sent_value'
                                targetFieldName='source'
                                newValue={{ image: '', source: '' }}
                            >
                                <input name='image' />
                                <input name='source' aria-label='source' />
                            </ArrayInput>
                        </FormProvider>
                    </I18nContext.Provider>
                </TabContext.Provider>
            );
        };

        render(<HarnessReceiver />);

        await waitFor(() => {
            const values = formRef?.getValues('ref_images') as any[];
            expect(values?.[0]?.source).toBe('from_receivers');
        });
    });

    it('wraps a bare filename string (cross-tab send) into a single entry', async () => {
        let formRef: any;
        const HarnessSent = () => {
            const form = useForm({
                defaultValues: {
                    reference_images: 'sent_file.png',
                },
            });
            useEffect(() => {
                formRef = form;
            }, [form]);

            const ctx = makeCtx('T2I');

            return (
                <TabContext.Provider value={ctx}>
                    <I18nContext.Provider
                        value={{ ...defaultValue, polyglot, locale: 'en' }}
                    >
                        <FormProvider {...form}>
                            <ArrayInput
                                name='reference_images'
                                max={10}
                                newValue={{}}
                            >
                                <input name='image' />
                            </ArrayInput>
                        </FormProvider>
                    </I18nContext.Provider>
                </TabContext.Provider>
            );
        };

        render(<HarnessSent />);

        await waitFor(() => {
            const values = formRef?.getValues(
                'reference_images',
            ) as any[];
            expect(Array.isArray(values)).toBe(true);
            expect(values[0]?.image).toBe('sent_file.png');
        });
    });

    it('appends a sent filename to the existing entries instead of wiping them', async () => {
        let formRef: any;
        const HarnessSentExisting = () => {
            const form = useForm({
                defaultValues: {
                    reference_images: [{ image: 'existing.png' }],
                },
            });
            useEffect(() => {
                formRef = form;
            }, [form]);

            const ctx = makeCtx('T2I');

            return (
                <TabContext.Provider value={ctx}>
                    <I18nContext.Provider
                        value={{ ...defaultValue, polyglot, locale: 'en' }}
                    >
                        <FormProvider {...form}>
                            <ArrayInput
                                name='reference_images'
                                max={10}
                                newValue={{}}
                            >
                                <input name='image' />
                            </ArrayInput>
                        </FormProvider>
                    </I18nContext.Provider>
                </TabContext.Provider>
            );
        };

        render(<HarnessSentExisting />);

        // Simulate the cross-tab send: the restore writes a bare filename
        // over the array field.
        act(() => {
            formRef?.setValue('reference_images', 'sent_file.png');
        });

        await waitFor(() => {
            const values = formRef?.getValues(
                'reference_images',
            ) as any[];
            expect(Array.isArray(values)).toBe(true);
            expect(values.map((v) => v?.image)).toEqual([
                'existing.png',
                'sent_file.png',
            ]);
        });
    });

    it('replaces the first entry with a sent filename when asked to', async () => {
        let formRef: any;
        const HarnessReplaceFirst = () => {
            const form = useForm({
                defaultValues: {
                    reference_images: [
                        { image: 'edited.png' },
                        { image: 'reference.png' },
                    ],
                },
            });
            useEffect(() => {
                formRef = form;
            }, [form]);

            const ctx = makeCtx('I2I');

            return (
                <TabContext.Provider value={ctx}>
                    <I18nContext.Provider
                        value={{ ...defaultValue, polyglot, locale: 'en' }}
                    >
                        <FormProvider {...form}>
                            <ArrayInput
                                name='reference_images'
                                max={10}
                                newValue={{}}
                                receiverPlacement='replace-first'
                            >
                                <input name='image' />
                            </ArrayInput>
                        </FormProvider>
                    </I18nContext.Provider>
                </TabContext.Provider>
            );
        };

        render(<HarnessReplaceFirst />);

        // A tab that edits its own result sends it back as the next iteration
        // of the first picture: that row is replaced, the references behind it
        // survive.
        act(() => {
            formRef?.setValue('reference_images', 'sent_file.png');
        });

        await waitFor(() => {
            const values = formRef?.getValues(
                'reference_images',
            ) as any[];
            expect(values.map((v) => v?.image)).toEqual([
                'sent_file.png',
                'reference.png',
            ]);
        });
    });
});

// ============================================================================
// Compact file picker: the cap
// ============================================================================

describe('ArrayInput compact file picker', () => {
    const HarnessPick = ({
        max,
        existing = 0,
    }: {
        max: number;
        existing?: number;
    }) => {
        const form = useForm({
            defaultValues: {
                ref_videos: Array.from({ length: existing }, (_, i) => ({
                    video: `old${i}.mp4`,
                })),
            },
        });
        const ctx = makeCtx('R2V');

        return (
            <TabContext.Provider value={ctx}>
                <I18nContext.Provider
                    value={{ ...defaultValue, polyglot, locale: 'en' }}
                >
                    <FormProvider {...form}>
                        <ArrayInput
                            name='ref_videos'
                            keyField='video'
                            max={max}
                            newValue={{ video: '' }}
                        >
                            <input name='video' />
                        </ArrayInput>
                        <span data-testid='values'>
                            {JSON.stringify(form.watch('ref_videos'))}
                        </span>
                    </FormProvider>
                </I18nContext.Provider>
            </TabContext.Provider>
        );
    };

    const pick = (names: string[]) => {
        const input = document.querySelector(
            'input[type=file]',
        ) as HTMLInputElement;
        expect(input).toBeTruthy();
        // The picker hands the handler a FileList; jsdom cannot build one, and
        // the handler only reads `files` and walks it.
        Object.defineProperty(input, 'files', {
            value: names.map((n) => new File(['x'], n, { type: 'image/png' })),
            configurable: true,
        });
        fireEvent.change(input);
    };

    const videos = async () => {
        const read = await screen.findByTestId('values');
        return JSON.parse(read.textContent || '[]').map((v: any) => v.video);
    };

    it('caps a multi-file pick at the slots still free', async () => {
        render(<HarnessPick max={2} />);

        pick(['a.png', 'b.png', 'c.png', 'd.png']);

        await waitFor(async () => {
            expect(await videos()).toEqual(['up_a.png', 'up_b.png']);
        });
    });

    it('counts the rows already there against the cap', async () => {
        render(<HarnessPick max={3} existing={2} />);

        pick(['a.png', 'b.png', 'c.png']);

        await waitFor(async () => {
            expect(await videos()).toEqual([
                'old0.mp4',
                'old1.mp4',
                'up_a.png',
            ]);
        });
    });
});

// ============================================================================
// Root margin
// ============================================================================

describe('ArrayInput root sx', () => {
    // The array brings no margin of its own, so a tab that stacks another
    // control under it passes the gap through sx. Each render mode has its own
    // root, and a root that ignores sx glues its thumbnails to what follows.
    it('puts the tab-supplied sx on the compact root', () => {
        const { container } = render(<Harness sx={{ mb: 2 }} />);

        expect(container.firstElementChild).toHaveStyle({
            'margin-bottom': '16px',
        });
    });

    it('puts the tab-supplied sx on the list-mode root', () => {
        const { container } = render(<Harness sx={{ mb: 2 }} listMode />);

        expect(container.firstElementChild).toHaveStyle({
            'margin-bottom': '16px',
        });
    });
});
