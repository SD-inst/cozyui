import 'fake-indexeddb/auto';
import { useEffect } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { renderHook, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { describe, expect, it } from 'vitest';
import { store } from '../redux/store';
import {
    h3ModsMediaField,
    type h3AssetFieldsType,
} from '../components/chat/h3Assets';
import { type mediaFieldType } from '../components/chat/chatAssets';
import { useMiniMaxH3FirstMessageTransform } from './useMiniMaxH3FirstMessageTransform';

const fields: mediaFieldType[] = [
    { name: 'ref_images', kind: 'image', itemField: 'image' },
    { name: 'ref_videos', kind: 'video', itemField: 'video' },
    { name: 'ref_audio', kind: 'audio', itemField: 'audio' },
    h3ModsMediaField,
];
const assets: h3AssetFieldsType = {
    mods: 'refmods',
    images: 'ref_images',
    videos: 'ref_videos',
    audios: 'ref_audio',
};

/**
 * The hook reads the provider's capabilities from the settings, which arrive a
 * tick after the mount, so the assertions wait for them rather than pinning the
 * first render.
 */
/**
 * No control of the tab is mounted here, and an unregistered field is what
 * `useWatch` answers with its own fallback rather than with the form's
 * defaults. Writing the values is what a control would do.
 */
const FormHarness = ({
    values,
    children,
}: {
    values: Record<string, unknown>;
    children: React.ReactNode;
}) => {
    const form = useForm();
    useEffect(() => {
        Object.entries(values).forEach(([name, value]) => {
            form.setValue(name, value);
        });
    }, [form, values]);
    return (
        <Provider store={store}>
            <FormProvider {...form}>{children}</FormProvider>
        </Provider>
    );
};

const renderTransform = (
    values: Record<string, unknown>,
    options: Partial<Parameters<typeof useMiniMaxH3FirstMessageTransform>[0]> = {},
) => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
        <FormHarness values={values}>{children}</FormHarness>
    );
    return renderHook(
        () =>
            useMiniMaxH3FirstMessageTransform({
                fields,
                assets,
                aspectField: 'aspect_ratio',
                ...options,
            }),
        { wrapper },
    );
};

const firstMessage = async (
    { result }: ReturnType<typeof renderTransform>,
    text: string,
): Promise<string> => {
    let message = '';
    await waitFor(() => {
        message = result.current(text);
        expect(message).toContain('description=' + text);
    });
    return message;
};

describe('useMiniMaxH3FirstMessageTransform', () => {
    it('writes the length, the shape, and the label of every asset', async () => {
        const message = await firstMessage(
            renderTransform({
                length: 5,
                aspect_ratio: '16:9 (Widescreen)',
                ref_images: [{ image: 'a.png' }, { image: 'b.png' }],
                ref_videos: [{ video: 'v.mp4' }],
            }),
            'a dog',
        );
        expect(message).toBe(
            [
                'length=5',
                'aspect=16:9',
                '// mapping:',
                '// <Picture 1> = in image 1',
                '// <Picture 2> = in image 2',
                '// <Audio 1> = in the soundtrack of <Video 1>',
                '// <Video 1> = not in this message',
                'description=a dog',
            ].join('\n'),
        );
    });

    it('keeps the shape and drops the duration for a still image', async () => {
        const message = await firstMessage(
            renderTransform({
                length: 0,
                aspect_ratio: '1:1 (Square)',
                ref_images: [{ image: 'a.png' }],
            }),
            'a dog',
        );
        expect(message).toBe(
            [
                'aspect=1:1',
                '// mapping:',
                '// <Picture 1> = in image 1',
                'description=a dog',
            ].join('\n'),
        );
    });

    it('says nothing about a shape the run does not have', async () => {
        const message = await firstMessage(
            renderTransform(
                { length: 10, ref_audio: [{ audio: 'voice.mp3' }] },
                { aspectField: undefined, lengthDefault: 10 },
            ),
            'a song',
        );
        expect(message).toBe(
            [
                'length=10',
                '// mapping:',
                '// <Audio 1> = not in this message (audio file 1)',
                'description=a song',
            ].join('\n'),
        );
    });

    it('writes no mapping when the task has no assets', async () => {
        const message = await firstMessage(
            renderTransform({ length: 5, aspect_ratio: '16:9 (Widescreen)' }),
            'a dog',
        );
        expect(message).toBe('length=5\naspect=16:9\ndescription=a dog');
    });
});
