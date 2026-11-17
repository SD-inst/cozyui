import { render } from '@testing-library/react';
import { FormProvider, useForm } from 'react-hook-form';
import { describe, expect, it } from 'vitest';
import { useDrama3FirstMessageTransform } from './useDrama3FirstMessageTransform';

const Result = () => {
    const transform = useDrama3FirstMessageTransform();
    return <div data-testid='result'>{transform('a dialogue')}</div>;
};

const renderTransform = (values: Record<string, any>) =>
    render(
        (() => {
            const Inner = () => {
                const form = useForm({ defaultValues: values });
                return (
                    <FormProvider {...form}>
                        <Result />
                    </FormProvider>
                );
            };
            return <Inner />;
        })(),
    );

const text = (container: HTMLElement) =>
    container.querySelector('[data-testid="result"]')!.textContent;

describe('useDrama3FirstMessageTransform', () => {
    it('sends only the description when no voice is cast', () => {
        const { container } = renderTransform({ speakers: [] });
        expect(text(container)).toBe('description=a dialogue');
    });

    it('lists the cast with the tag that performs each speaker', () => {
        const { container } = renderTransform({
            speakers: [
                { audio: 'a.wav', character: 'Anna' },
                { audio: 'b.wav', character: 'Bob' },
            ],
        });
        expect(text(container)).toBe(
            'speakers=Anna = <|speaker:0|>, Bob = <|speaker:1|>\n' +
                'description=a dialogue',
        );
    });

    it('still names a single speaker, so the model writes no tags for it', () => {
        const { container } = renderTransform({
            speakers: [{ audio: 'a.wav', character: 'Anna' }],
        });
        expect(text(container)).toBe(
            'speakers=Anna = <|speaker:0|>\ndescription=a dialogue',
        );
    });
});
