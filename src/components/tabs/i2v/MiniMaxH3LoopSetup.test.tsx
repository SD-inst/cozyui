import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FormProvider, useForm } from 'react-hook-form';
import type { UseFormReturn } from 'react-hook-form';
import toast from 'react-hot-toast';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { polyglot } from '../../../testUtils';
import { I18nContext, defaultValue } from '../../../i18n/I18nContext';
import { db } from '../../history/db';
import { MiniMaxH3LoopSetup } from './MiniMaxH3LoopSetup';
import { VIDEO_JOIN_TAB } from '../upscale/VideoJoin';

// The size of the source clip, as the row's own «use this resolution» button
// reads it: the loop setup applies the same size, so the bridge is rendered on
// the canvas the source already lives on. 1284×700 stands for any file whose
// size is not already a multiple of 32.
vi.mock('../../../hooks/useFileResolution', () => ({
    useFileResolution: () => ({ width: 1284, height: 700 }),
}));
vi.mock('react-hot-toast', () => ({
    default: { success: vi.fn(), error: vi.fn() },
}));

const row = {
    video: '',
    no_audio: false,
    trim: 39,
    last: false,
    keyframe: false,
    latent: false,
    reference: false,
    keyframe_frame: 0,
    skip: false,
    skip_chat: false,
};

const Harness = ({
    rows,
    onForm,
}: {
    rows: unknown[];
    onForm?: (form: UseFormReturn<any>) => void;
}) => {
    const form = useForm({
        defaultValues: {
            ref_videos: rows,
            length: 7,
            interpolation_multiplier: 1,
            custom_resolution: { enabled: false, width: 864, height: 480 },
            // On, so the assertion that the setup turns it off means something.
            latent_upscale: {
                enabled: true,
                megapixels: 1,
                sampler: 'er_sde',
                seed: 1024,
                steps: 3,
            },
        },
    });
    onForm?.(form as UseFormReturn<any>);
    return (
        <I18nContext.Provider value={{ ...defaultValue, polyglot, locale: 'en' }}>
            <FormProvider {...form}>
                <MiniMaxH3LoopSetup />
            </FormProvider>
        </I18nContext.Provider>
    );
};

const open = () => {
    fireEvent.click(screen.getByRole('button', { name: /setup loop/i }));
    return screen.getByRole('dialog');
};

describe('MiniMaxH3LoopSetup', () => {
    beforeEach(async () => {
        vi.clearAllMocks();
        await db.formState.clear();
    });

    it('is dead while the tab holds no video', () => {
        render(<Harness rows={[{ ...row }]} />);
        expect(screen.getByRole('button', { name: /setup loop/i })).toBeDisabled();
    });

    it('prefills the dialog from the tab it is standing on', () => {
        render(<Harness rows={[{ ...row, video: 'a.mp4' }]} />);
        const dialog = open();
        // The overlap comes from the row's trim, the length and the multiplier
        // from the tab's own controls.
        expect(
            screen.getByRole('slider', { name: 'loop overlap' }),
        ).toHaveAttribute('aria-valuenow', '39');
        expect(screen.getByRole('slider', { name: 'bridge length' })).toHaveAttribute(
            'aria-valuenow',
            '7',
        );
        expect(
            screen.getByRole('slider', { name: 'interpolation' }),
        ).toHaveAttribute('aria-valuenow', '1');
        expect(dialog).toHaveTextContent('Video join seam: 39 frames');
    });

    it('sets up both tabs from one confirmation', async () => {
        let form: UseFormReturn<any> | undefined;
        render(
            <Harness
                onForm={(f) => {
                    form = f;
                }}
                rows={[
                    { ...row, video: 'a.mp4' },
                    { ...row, video: 'b.mp4' },
                    { ...row, video: 'c.mp4' },
                ]}
            />,
        );
        open();
        fireEvent.keyDown(screen.getByRole('slider', { name: 'interpolation' }), {
            key: 'ArrowRight',
        });
        expect(
            screen.getByRole('dialog'),
        ).toHaveTextContent('Video join seam: 78 frames');
        fireEvent.click(screen.getByRole('button', { name: /ok/i }));

        await waitFor(() => expect(toast.success).toHaveBeenCalled());
        expect(await db.formState.get(VIDEO_JOIN_TAB)).toBeDefined();

        // R2V: the same clip twice, the third row gone, the bridge sized.
        const rows = form!.getValues('ref_videos');
        expect(rows).toHaveLength(2);
        expect(rows.map((r: any) => r.video)).toEqual(['a.mp4', 'a.mp4']);
        expect(rows[0]).toMatchObject({
            trim: 39,
            last: true,
            latent: true,
            keyframe: false,
            keyframe_frame: 0,
        });
        expect(rows[1]).toMatchObject({
            trim: 39,
            last: false,
            latent: true,
            keyframe: true,
            skip_chat: true,
        });
        expect(form!.getValues('length')).toBe(7);
        expect(form!.getValues('interpolation_multiplier')).toBe(2);
        // The canvas follows the source clip, snapped to the H3 multiple of 32.
        expect(form!.getValues('custom_resolution')).toMatchObject({
            enabled: true,
            width: 1280,
            height: 704,
        });
        // The bridge has to come out at the source's own size, so the second
        // sampling pass is off — the user can switch it back on afterwards.
        expect(form!.getValues('latent_upscale.enabled')).toBe(false);

        // Video join: the source in its first slot and both seam sliders at the
        // length the interpolated bridge really has.
        const join = JSON.parse((await db.formState.get(VIDEO_JOIN_TAB))!.state);
        expect(join.videos[0].video).toBe('a.mp4');
        expect(join.overlap).toBe(78);
        expect(join.loop_overlap).toBe(78);
        expect(join.loop).toBe(true);
    });

    it('keeps what the join tab already held', async () => {
        await db.formState.put({
            tab: VIDEO_JOIN_TAB,
            state: JSON.stringify({
                videos: [{ video: '' }, { video: 'earlier.mp4' }],
                correct_brightness: false,
            }),
        });
        render(<Harness rows={[{ ...row, video: 'a.mp4' }]} />);
        open();
        fireEvent.click(screen.getByRole('button', { name: /ok/i }));
        await waitFor(() => expect(toast.success).toHaveBeenCalled());
        const join = JSON.parse((await db.formState.get(VIDEO_JOIN_TAB))!.state);
        expect(join.videos).toEqual([
            { video: 'a.mp4', skip: false },
            { video: 'earlier.mp4' },
        ]);
        expect(join.correct_brightness).toBe(false);
    });

    it('refuses to confirm a bridge that cannot host both anchors', () => {
        render(<Harness rows={[{ ...row, video: 'a.mp4', trim: 719 }]} />);
        open();
        // 719 frozen frames at each end of a 7-second bridge: the dialog says so
        // instead of letting the user pay for a render that cannot work.
        expect(screen.getByRole('button', { name: /ok/i })).toBeDisabled();
        expect(screen.getByRole('dialog')).toHaveTextContent(
            'Latent anchors collide',
        );
    });
});
