import {
    anchorPlanProblem,
    computeAnchorPlan,
    KEYFRAME_MAX_FRAME,
    TRIM_MAX,
    TRIM_MIN,
    TRIM_STEP,
} from '../../controls/MiniMaxH3LatentAnchor';
import { TReferenceVideoRow } from '../../controls/MiniMaxH3ReferenceRows';

/**
 * The loop setup: one video, two latent anchors, one join.
 *
 * A seamless loop has to bring the end of a clip back to its own beginning.
 * R2V renders the bridge between them from two anchors over the SAME clip: the
 * clip's tail is frozen into the first slots of the bridge (so the bridge
 * continues where the clip stopped), its head into the last ones (so the bridge
 * hands the clip's opening back). Video join then crossfades the clip into the
 * bridge at each seam — and since a seam joins identical frames, the crossfade
 * is invisible and the result replays without a cut.
 */

/** What the setup dialog collects. */
export type TLoopSetup = {
    /** Overlap in source frames; only the trim ladder lengths can be frozen. */
    overlap: number;
    /** Bridge length in seconds — the R2V `length` control. */
    length: number;
    /** The R2V interpolation multiplier. */
    interpolation: number;
};

/**
 * A `ref_videos` row as the loop setup writes it: every field the row controls
 * read, so nothing is inherited from the row this one replaces.
 */
export type TLoopVideoRow = TReferenceVideoRow & {
    keyframe: boolean;
    latent: boolean;
    reference: boolean;
    keyframe_frame: number;
    skip: boolean;
    skip_chat: boolean;
};

/**
 * The video of the first filled `ref_videos` row, or null when the tab holds no
 * video at all — the loop is cut from one clip, and there is nothing to invent.
 */
export const loopSourceVideo = (
    rows: { video?: string }[] | undefined,
): string | null => rows?.find((row) => !!row?.video)?.video ?? null;

/**
 * The ladder length a requested overlap really freezes: the nearest value the
 * trim slider offers, which is the shape `anchorFitFrames` cuts the row to. The
 * dialog's slider only lands on the ladder by itself; this keeps a value typed
 * into its number box from quietly freezing a different number of frames than
 * the join seam then crossfades. The result is always a rung of the ladder, so
 * it never runs past the last one the slider can reach.
 */
export const snapLoopOverlap = (frames: number): number => {
    const rungs = Math.floor((TRIM_MAX - TRIM_MIN) / TRIM_STEP);
    const rung = Math.max(
        0,
        Math.min(rungs, Math.round((frames - TRIM_MIN) / TRIM_STEP)),
    );
    return TRIM_MIN + rung * TRIM_STEP;
};

/**
 * The two `ref_videos` rows of the loop, in the order the bridge reads them:
 * the tail of the clip at its start, the head of the clip at its end.
 *
 * The end anchor asks for the last position the slider offers rather than for
 * the last frame of the bridge: a span that reaches the final frame is placed
 * flush with the video end, so the request is right for any bridge length.
 *
 * That end anchor also gets the conditioning guide (`keyframe`), which the start
 * one does without: continuing the clip's own motion is something the model can
 * infer, while the hand-back to the opening is the seam it keeps missing, so it
 * is shown twice — frozen in the latent and handed to the sampler as a guide.
 * `skip_chat` keeps the second copy of the clip out of the chat attachments,
 * which would otherwise describe the same footage twice for one prompt.
 */
export const loopRows = (video: string, overlap: number): TLoopVideoRow[] => {
    const trim = snapLoopOverlap(overlap);
    return [
        {
            video,
            no_audio: false,
            trim,
            last: true,
            keyframe: false,
            latent: true,
            reference: false,
            keyframe_frame: 0,
            skip: false,
            skip_chat: false,
        },
        {
            video,
            no_audio: false,
            trim,
            last: false,
            keyframe: true,
            latent: true,
            reference: false,
            keyframe_frame: KEYFRAME_MAX_FRAME,
            skip: false,
            skip_chat: true,
        },
    ];
};

/**
 * The seam Video join has to crossfade, in frames of the files it joins.
 *
 * The bridge is rendered at the interpolation multiplier, so every frame of the
 * frozen overlap became that many frames of the file the join receives — and the
 * overlap of the source, which was cut at the same multiplier, scales the same
 * way. One number, both seams.
 */
export const loopJoinOverlap = (setup: TLoopSetup): number =>
    snapLoopOverlap(setup.overlap) * setup.interpolation;

/** Why the dialog cannot be confirmed. `key` is a full `errors.` key. */
export type TLoopSetupProblem = {
    key: string;
    params: Record<string, string | number>;
};

/**
 * Checks the layout before anything is written to either tab: the same plan the
 * generation will build (`computeAnchorPlan` over the two rows) and the same
 * check (`anchorPlanProblem`) that refuses it. A bridge too short to host both
 * frozen regions is caught here, in the dialog, rather than after the queue has
 * been paid for.
 */
export const loopSetupProblem = (
    setup: TLoopSetup,
): TLoopSetupProblem | null => {
    if (setup.interpolation > 1 && setup.length < 2) {
        // Below 2 seconds the RIFE insert is skipped entirely, and the join seam
        // would be sized for frames that are never rendered.
        return {
            key: 'errors.loop_interpolation_needs_length',
            params: { length: 2 },
        };
    }
    const overlap = snapLoopOverlap(setup.overlap);
    const plan = computeAnchorPlan(setup.length, [
        { kind: 'video', index: 0, position: 0, trim: overlap, latent: true },
        {
            kind: 'video',
            index: 1,
            position: KEYFRAME_MAX_FRAME,
            trim: overlap,
            latent: true,
        },
    ]);
    if (!plan) {
        return { key: 'errors.loop_bridge_too_short', params: {} };
    }
    const problem = anchorPlanProblem(plan);
    return problem ? { key: 'errors.' + problem.key, params: problem.params } : null;
};

/**
 * The Video join form values the loop needs, merged over whatever the tab held.
 * Only the first slot is written — the loop is [source, bridge], and the bridge
 * arrives when the user sends it there. The slot is un-skipped on the way: a
 * row the user skipped for the job that was open then would silently drop the
 * source from this one.
 */
export const loopJoinState = <T extends Record<string, unknown>>(
    stored: T,
    video: string,
    overlap: number,
): T & Record<string, unknown> => {
    const videos = Array.isArray(stored.videos)
        ? [...(stored.videos as unknown[])]
        : [];
    const first =
        typeof videos[0] === 'object' && videos[0] !== null
            ? (videos[0] as object)
            : {};
    videos[0] = { ...first, video, skip: false };
    return { ...stored, videos, overlap, loop_overlap: overlap, loop: true };
};
