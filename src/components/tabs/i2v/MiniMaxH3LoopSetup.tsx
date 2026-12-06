import { Repeat } from '@mui/icons-material';
import {
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Typography,
} from '@mui/material';
import { useState } from 'react';
import {
    FormProvider,
    useForm,
    useFormContext,
    useWatch,
} from 'react-hook-form';
import toast from 'react-hot-toast';
import { snapH3Size } from '../../controls/MiniMaxH3CustomResolutionHandler';
import {
    anchorLayoutFor,
    FPS,
    KEYFRAME_MAX_FRAME,
    TRIM_MAX,
    TRIM_MIN,
    TRIM_STEP,
} from '../../controls/MiniMaxH3LatentAnchor';
import { HelpButton } from '../../controls/HelpButton';
import { LengthInput } from '../../controls/LengthSlider';
import { SliderInput } from '../../controls/SliderInput';
import { useFileResolution } from '../../../hooks/useFileResolution';
import { useTranslate } from '../../../i18n/I18nContext';
import { db } from '../../history/db';
import { VIDEO_JOIN_TAB } from '../upscale/VideoJoin';
import {
    loopJoinOverlap,
    loopJoinState,
    loopRows,
    loopSetupProblem,
    loopSourceVideo,
    snapLoopOverlap,
    TLoopSetup,
} from './loopSetup';

/**
 * «Setup loop»: fills in both halves of a seamless loop in one go.
 *
 * The R2V side gets the two `ref_videos` rows of the bridge (see `loopRows`)
 * plus its length and interpolation; the Video join side gets the source video
 * in its first slot and the seam length that matches the frozen regions. What
 * stays for the user is the part that cannot be automated: render the bridge,
 * then send it into the second slot of the join and generate.
 *
 * The button is dead while the tab holds no video — the loop is cut from one
 * clip, and there is nothing to cut.
 */
export const MiniMaxH3LoopSetup = () => {
    const tr = useTranslate();
    const { getValues, setValue } = useFormContext();
    // No `defaultValue` here on purpose: useWatch answers a first render with
    // the default it was handed instead of the form's, which would leave the
    // button dead until the next keystroke on a form that was only restored.
    const rows = useWatch({ name: 'ref_videos' });
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const form = useForm<TLoopSetup>({
        defaultValues: { overlap: TRIM_MIN, length: 5, interpolation: 1 },
    });
    const video = loopSourceVideo(rows as { video?: string }[]);
    // The same size the row's own «use this resolution» button reads, so the
    // bridge is rendered on the canvas the source clip already lives on.
    const size = useFileResolution(video ?? undefined);
    const overlap = useWatch({ control: form.control, name: 'overlap' });
    const length = useWatch({ control: form.control, name: 'length' });
    const interpolation = useWatch({
        control: form.control,
        name: 'interpolation',
    });
    const problem = loopSetupProblem({ overlap, length, interpolation });
    const head = anchorLayoutFor(length, 0, snapLoopOverlap(overlap));
    const tail = anchorLayoutFor(
        length,
        KEYFRAME_MAX_FRAME,
        snapLoopOverlap(overlap),
    );

    const openDialog = () => {
        const filled = (
            getValues('ref_videos') as { video?: string; trim?: number }[] || []
        ).find((row) => !!row?.video);
        form.reset({
            overlap: filled?.trim || TRIM_MIN,
            length: getValues('length') ?? 5,
            interpolation: getValues('interpolation_multiplier') ?? 1,
        });
        setOpen(true);
    };

    /**
     * Fills the Video join tab without leaving this one.
     *
     * A tab's form is reset the moment the user switches away from it and is
     * restored from its `db.formState` row when they come back, so writing into
     * the live form of a hidden tab would be undone before anyone could see it.
     * The persisted row is the one place the values survive that round trip, so
     * that is what gets written — merged, never replaced, so whatever else the
     * tab held keeps its value.
     */
    const fillVideoJoin = async (filename: string, frames: number) => {
        const stored = await db.formState.get(VIDEO_JOIN_TAB);
        const values = loopJoinState(
            stored ? JSON.parse(stored.state) : {},
            filename,
            frames,
        );
        await db.formState.put({
            tab: VIDEO_JOIN_TAB,
            state: JSON.stringify(values),
        });
    };

    const apply = async () => {
        if (!video) {
            return;
        }
        const setup = form.getValues();
        setBusy(true);
        try {
            setValue('ref_videos', loopRows(video, setup.overlap), {
                shouldDirty: true,
            });
            setValue('length', setup.length, { shouldDirty: true });
            setValue('interpolation_multiplier', setup.interpolation, {
                shouldDirty: true,
            });
            if (size) {
                setValue('custom_resolution.enabled', true);
                setValue('custom_resolution.width', snapH3Size(size.width));
                setValue('custom_resolution.height', snapH3Size(size.height));
            }
            // The bridge is crossfaded into the source frame for frame, so it
            // has to come out on the source's own canvas. The upscale pass
            // targets a megapixel figure rounded to multiples of 32 and the
            // anchor fit chain crops the clip to fit that canvas, so a bridge
            // rendered through it stops lining up with the source at the seams.
            // Off once, here: turning it back on is the user's business.
            setValue('latent_upscale.enabled', false, { shouldDirty: true });
            await fillVideoJoin(video, loopJoinOverlap(setup));
            setOpen(false);
            // The sentence names the next two clicks, and the default 2 s of a
            // toast is not enough to read it, let alone act on it.
            toast.success(tr('toasts.loop_ready'), { duration: 7000 });
        } catch (err) {
            toast.error(tr('toasts.error_setting_up_loop', { err: err }));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Box sx={{ mt: 4 }}>
            <Box display='flex' alignItems='center' gap={1}>
                <Button
                    size='small'
                    variant='outlined'
                    startIcon={<Repeat />}
                    onClick={openDialog}
                    disabled={!video}
                >
                    {tr('controls.setup_loop')}
                </Button>
                <HelpButton title='loop_setup' />
            </Box>
            <Dialog open={open} onClose={() => setOpen(false)} maxWidth='xs'>
                <FormProvider {...form}>
                    <Box component='form' onSubmit={(e) => e.preventDefault()}>
                        <DialogTitle>{tr('controls.setup_loop')}</DialogTitle>
                        <DialogContent>
                            <Box
                                display='flex'
                                flexDirection='column'
                                gap={1}
                                sx={{ minWidth: 320 }}
                            >
                                <LengthInput
                                    name='overlap'
                                    label='loop_overlap'
                                    tooltip='loop_overlap'
                                    // The ladder of the reference-row trim: every
                                    // value here is a length the VAE can freeze as
                                    // it is, so it is also the length the join cuts.
                                    min={TRIM_MIN}
                                    max={TRIM_MAX}
                                    step={TRIM_STEP}
                                    fps={FPS}
                                    defaultValue={TRIM_MIN}
                                />
                                <SliderInput
                                    name='length'
                                    label='loop_bridge_length'
                                    tooltip='loop_bridge_length'
                                    min={1}
                                    max={30}
                                    step={0.1}
                                    defaultValue={5}
                                />
                                <SliderInput
                                    name='interpolation'
                                    label='loop_interpolation'
                                    tooltip='loop_interpolation'
                                    min={1}
                                    max={5}
                                    step={1}
                                    defaultValue={1}
                                />
                                <Typography
                                    variant='caption'
                                    color='text.secondary'
                                >
                                    {tr('controls.loop_join_overlap', {
                                        frames: loopJoinOverlap({
                                            overlap,
                                            length,
                                            interpolation,
                                        }),
                                    })}
                                    {size
                                        ? ' · ' +
                                          tr('controls.loop_canvas', {
                                              width: snapH3Size(size.width),
                                              height: snapH3Size(size.height),
                                          })
                                        : ''}
                                </Typography>
                                {head && tail && (
                                    <Typography
                                        variant='caption'
                                        color='text.secondary'
                                    >
                                        {tr('controls.loop_head_anchor')} —{' '}
                                        {tr('controls.anchor_frozen', {
                                            start: head.frozenStart,
                                            end: head.frozenEnd,
                                        })}
                                        <br />
                                        {tr('controls.loop_tail_anchor')} —{' '}
                                        {tr('controls.anchor_frozen', {
                                            start: tail.frozenStart,
                                            end: tail.frozenEnd,
                                        })}
                                    </Typography>
                                )}
                                {problem && (
                                    <Typography
                                        variant='body2'
                                        color='error'
                                        sx={{ mt: 1 }}
                                    >
                                        {tr(problem.key, problem.params)}
                                    </Typography>
                                )}
                            </Box>
                        </DialogContent>
                        <DialogActions>
                            <Button onClick={() => setOpen(false)}>
                                {tr('controls.cancel')}
                            </Button>
                            <Button
                                variant='contained'
                                color='success'
                                disabled={!!problem || busy}
                                onClick={apply}
                            >
                                {tr('controls.ok')}
                            </Button>
                        </DialogActions>
                    </Box>
                </FormProvider>
            </Dialog>
        </Box>
    );
};
