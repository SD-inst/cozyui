import { act, renderHook, waitFor } from '@testing-library/react';
import { ReactNode } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { describe, expect, it } from 'vitest';
import { useStructuredPromptReceiver } from './useStructuredPromptReceiver';

type formType = {
    caption: string;
    lyrics: string;
    prompt: string;
};

const chatSections: [string, string][] = [
    ['caption', 'caption'],
    ['lyrics', 'lyrics'],
];

/**
 * Mounts the receiver in a form of its own and hands back the live form, so a
 * test can write the transient field the way the chat does.
 */
const mount = (sections = chatSections) => {
    let form!: ReturnType<typeof useForm<formType>>;
    const Wrapper = ({ children }: { children: ReactNode }) => {
        const methods = useForm<formType>({
            defaultValues: { caption: 'old', lyrics: 'keep', prompt: '' },
        });
        // The wrapper renders once — nothing in it subscribes to form state —
        // so this is the instance the receiver was mounted with.
        form = methods;
        return <FormProvider {...methods}>{children}</FormProvider>;
    };
    renderHook(() => useStructuredPromptReceiver(sections), {
        wrapper: Wrapper,
    });
    return () => form;
};

const write = (form: ReturnType<typeof useForm<formType>>, text: string) =>
    act(() => {
        form.setValue('prompt', text);
    });

describe('useStructuredPromptReceiver', () => {
    it('distributes the sections of the chat answer into their own fields', async () => {
        const getForm = mount();

        write(getForm(), '// caption\nwarm synth pop\n// lyrics\n[Verse]\nhello');

        await waitFor(() =>
            expect(getForm().getValues().lyrics).toBe('[Verse]\nhello'),
        );
        expect(getForm().getValues().caption).toBe('warm synth pop');
    });

    it('clears the transient field so it never reaches another tab', async () => {
        const getForm = mount();

        write(getForm(), '// caption\nwarm synth pop');

        await waitFor(() =>
            expect(getForm().getValues().caption).toBe('warm synth pop'),
        );
        expect(getForm().getValues().prompt).toBeUndefined();
    });

    it('leaves a field alone when the answer has no such section', async () => {
        const getForm = mount();

        write(getForm(), '// caption\nwarm synth pop');

        await waitFor(() =>
            expect(getForm().getValues().caption).toBe('warm synth pop'),
        );
        expect(getForm().getValues().lyrics).toBe('keep');
    });

    it('matches a section header whatever case the model used', async () => {
        const getForm = mount([['caption', 'caption']]);

        write(getForm(), '// Caption\nwarm synth pop');

        await waitFor(() =>
            expect(getForm().getValues().caption).toBe('warm synth pop'),
        );
    });

    it('leaves the fields alone while the transient field is empty', () => {
        const getForm = mount();

        expect(getForm().getValues().caption).toBe('old');
        expect(getForm().getValues().lyrics).toBe('keep');
    });
});
