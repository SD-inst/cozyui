import { GenerationError } from '../../api/errors';
import { NodeRef, Workflow } from '../../api/graph';
import { insertGraph } from '../../api/utils';
import { controlType } from '../../redux/config';
import type { TRefEntry } from './MiniMaxH3KeyframeHandler';

/**
 * H3 latent anchoring: write an image/clip VAE-encoded straight into the AV
 * latent and freeze those slots from denoising with a nested `noise_mask`
 * (video + audio streams masked separately). Unlike MiniMaxH3AddGuide (a
 * conditioning token re-injected every step), the anchor is a plain latent
 * region: the sampler blends it back at every step, so the model never has to
 * "understand" an end-clip it was not trained on.
 *
 * A standalone audio row anchors the audio stream alone: it spends no video
 * slot, and what it freezes is the window of its own file at the position it
 * was asked for — which is how a recording becomes the soundtrack of the run
 * one for one.
 *
 * Temporal alignment (the whole point of the slot math below):
 * - the H3 video VAE chunks time at 17 pixel frames (token_drop 3 only at the
 *   very end), so a full-video latent of F = 17M+5 frames has T = 5M+2 slots
 *   and chunk i covers pixel frames [17i, 17i+17) <-> latent slots [5i, 5i+5);
 * - a clip encoded standalone gets the chunk structure of a standalone video:
 *   17m frames -> 5m-3 slots, 17m+5 frames -> 5m+2 slots. Only the 17m+5
 *   shape matches a region that ends flush with the video end (the trailing
 *   5-frame chunk == the video's trailing chunk), and the 17m trim + a 5-frame
 *   junk pad (its slots are cut off after encoding) matches a chunk-aligned
 *   interior region. A latent anchor therefore always starts on a 17-frame
 *   boundary, and its clip is the ladder rung at or above the trim — the one
 *   thing that makes the trim not frame-exact. A row that only conditions the
 *   model is neither snapped nor rounded up; see `referenceFitFrames`.
 * - the audio stream ([B,32,2,T_a]) is spliced along its last axis with core
 *   `LatentCut/LatentConcat(dim='x')` (for 4D latents 'x' == time) using the
 *   clip's own soundtrack (`TrimAudioDuration` + `VAEEncodeAudio`, which
 *   resamples to the audio VAE's 32 kHz and quantizes to ceil(40·s) slots).
 *   Masking plain zero audio slots instead is wrong: the audio latent space
 *   is mean/std-normalized, so a zero latent decodes to a faint hum, not to
 *   silence. Regions without a connected `ref_video_audios` / `ref_audios` are
 *   left fully denoised rather than frozen.
 */

/** The frame rate every reference row is resampled to, so frames and seconds
 *  mean the same thing everywhere the anchor machinery counts them. */
export const FPS = 24;
const AUDIO_LATENT_FPS = 40;
const AUDIO_VAE_SAMPLE_RATE = 32000;
const CHUNK = 17;
const CHUNK_SLOTS = 5;
const AUDIO_VAE_RATIO = 5 / 3;

/** Spatial size of the per-slot video mask images. The mask is constant per
 *  slot, so SetLatentNoiseMask's bilinear resize onto the latent grid is
 *  exact at any latent resolution (both passes: base and upscaled). */
const SLOT_MASK_SIZE = 8;

/**
 * The reference-row trim ladder. Every non-zero value on it is a length the VAE
 * can freeze as it is (17m+5 frames), so the number on the slider is the number
 * of frames the anchor holds — and the number to cut when joining the clips.
 * The loop setup sizes its overlap on this same ladder for exactly that reason.
 *
 * Which rung a typed value becomes depends on what the row is used for: the
 * latent anchor needs a clip at least as long as the region it freezes, while a
 * row that only conditions the model is cut to the rung at or below what was
 * asked, because the nodes themselves drop everything past it. See `snapTrim`.
 */
export const TRIM_MIN = CHUNK + 5;
export const TRIM_STEP = CHUNK;
export const TRIM_MAX = 720;

/** The top rung the ladder reaches: `TRIM_MAX` itself is not a `17m+5`. */
export const TRIM_TOP =
    TRIM_MIN + Math.floor((TRIM_MAX - TRIM_MIN) / TRIM_STEP) * TRIM_STEP;

/**
 * No trim at all: the row is not cut, so the clip reaches the run whole —
 * which is what a row used as a plain reference wants. A latent anchor of such
 * a row freezes the clip itself: as much of it as the run can host, in the
 * shape the VAE encodes as it is (see `wholeClipFitFrames`), from the end the
 * `last` toggle picks. Only when the browser has not measured the file yet
 * does it fall back to the one chunk it can always freeze.
 */
export const TRIM_NONE = 0;

/**
 * The longest audio trim the slider offers, in seconds: twice the longest run
 * the tab can render, so a longer recording can always be cut to a window that
 * covers it. A window past the end of the stream is cut off, never wrapped.
 */
export const AUDIO_TRIM_MAX = 60;

/** The last position the keyframe position slider offers. A region whose span
 *  reaches the last frame runs flush with the video end (see `computeAnchorPlan`),
 *  so asking for the last position is how an end anchor is placed without
 *  knowing the clip length. */
export const KEYFRAME_MAX_FRAME = 735;

export type TAnchorEntry = {
    kind: 'image' | 'video' | 'audio';
    /** Index inside the ref_images / ref_videos / ref_audio form array. */
    index: number;
    /** Anchor position in frames (the `keyframe_frame` field). */
    position: number;
    /** Trimmed source length in frames (the `trim` field, 0 = full clip). */
    trim: number;
    /**
     * Video rows with their trim switched off: the clip's own length in frames,
     * as the browser measured it. The frozen length has to be a literal in the
     * graph, and the browser is the only place the clip's length is known.
     */
    clipFrames?: number;
    /** Video rows that carry no soundtrack (`no_audio`): their region freezes
     *  video only, and the soundtrack of those frames stays to be generated. */
    noAudio?: boolean;
    /**
     * Audio rows only: the length of the window to freeze, in seconds (the
     * `trim` field of those rows, which counts seconds, not frames). Zero or
     * missing runs the window to the end of the stream.
     */
    seconds?: number;
    /** The row's `latent` toggle: its region is spliced into the sampler
     *  latent and its slots frozen, and that splice is the only reason the
     *  chunk grid binds anything — it decides both where the region can start
     *  and which rung of the trim ladder its clip has to be. A guide-only row
     *  spends no slot of the latent, which is what the layout check below
     *  counts, and sits on the model's own time axis where it was asked for. */
    latent: boolean;
};

export type TAnchorRegion = {
    kind: 'image' | 'video' | 'audio';
    index: number;
    /** Whether the row asked for the latent anchor (`TAnchorEntry.latent`).
     *  Only such regions freeze slots, so only they spend the latent budget
     *  `anchorPlanProblem` enforces. */
    latent: boolean;
    /** First latent slot to replace. Audio regions spend no video slot at all,
     *  which is what `slotLen: 0` says — and what makes every video-side chain
     *  skip them. */
    slotStart: number;
    /** Number of latent slots replaced. */
    slotLen: number;
    /** Anchor clip length in frames, always 17m+5 for videos (shared by the
     *  AddGuide and the latent splice, cut to exactly this many frames — the
     *  rung at or above the trim for a latent anchor, the one at or below it
     *  otherwise). Zero for audio regions, which have no frames to fit. */
    fitFrames: number;
    /** Frame index handed to MiniMaxH3AddGuide. A latent region is snapped to a
     *  17-frame chunk boundary (end-aligned for flush regions): its frames are
     *  spliced into the sampler latent at that same boundary, so the guide and
     *  the frozen region have to agree — which is what produced the flashes and
     *  the clip duplication when the two mechanisms disagreed. A row that only
     *  guides has no latent to line up with, and the node places the clip at
     *  `5/3 · frame_idx` on the model's own time axis for any index at all, so
     *  such a region keeps the position as it was asked for, clamped to what
     *  still fits. Audio regions have no chunk grid to snap to either. */
    guideFrameIndex: number;
    /** The region runs flush to the last latent slot (end anchor). It also
     *  decides which end of the reference row supplies the clip: tail for a
     *  flush region, head otherwise. */
    flush: boolean;
    /** First pixel frame covered (audio window computation). */
    frameStart: number;
    /** Pixel frames covered — always equal to `fitFrames`, so the number the
     *  user sized is the number that gets frozen. An audio region covers no
     *  frames of its own: this is the frame span its window amounts to, which
     *  is what the UI hint and the overlap message name. */
    frameCover: number;
    /** Audio latent slots to freeze ([a0, a1)), null for single images. */
    audio: [number, number] | null;
};

export type TAnchorPlan = {
    /** Total video frames (snapped to the 17k+5 grid, mirrors the graph). */
    frames: number;
    /** Total video latent slots. */
    slots: number;
    /** Total audio latent slots. */
    audioSlots: number;
    regions: TAnchorRegion[];
};

const snappedFrameCount = (seconds: number): number => {
    const raw = Math.max(5, Math.round(seconds * FPS));
    // Mirror the graph's ComfyMathExpression (Python semantics: `%` of a
    // negative number is non-negative — JS `%` is not).
    const mod = (((5 - (raw % CHUNK)) % CHUNK) + CHUNK) % CHUNK;
    return raw + mod;
};

/** The fitted anchor-clip length for a given trim (17m+5 frames). */
export const anchorFitFrames = (trim: number, maxChunks = Infinity): number => {
    const trimFrames = trim > 0 ? trim : CHUNK;
    const chunks = Math.min(maxChunks, Math.max(1, Math.round(trimFrames / CHUNK)));
    return CHUNK * chunks + 5;
};

/**
 * The clip length a row that only conditions the model really reaches the model
 * with: the largest `17m+5` at or below the trim, where `anchorFitFrames` picks
 * the next one above it.
 *
 * The difference is not the app's choice. Both nodes that can consume such a
 * row crop the clip down to the grid themselves and say nothing about it —
 * `MiniMaxH3AddGuide` runs `while guide_frames % 17 != 5: guide_frames -= 1`
 * over the batch it is handed, and `MiniMaxH3ReferenceToVideo` does the same to
 * every `ref_videos` entry after capping it at the video's own length. So a
 * clip of 100 frames is a clip of 90 to the model whichever way the row is
 * cut, and cutting it to 107 — what the anchor's round-up would do — only pays
 * to encode seventeen frames the model then throws away.
 */
export const referenceFitFrames = (
    trim: number,
    maxChunks = Infinity,
): number => {
    const chunks = Math.min(
        maxChunks,
        Math.max(1, Math.floor((trim - 5) / CHUNK)),
    );
    return CHUNK * chunks + 5;
};

/** The frame count of a clip the browser measured, at the rate every reference
 *  row is resampled to — the length an untrimmed anchor gets to freeze. */
export const clipFramesOf = (seconds: number): number =>
    Math.round(seconds * FPS);

/**
 * What a row with its trim switched off freezes: the clip's own length, in a
 * shape the VAE encodes as it is (17m+5), clamped to what the run can host.
 * The clip's length is rounded *down* to a rung on purpose: it comes from the
 * file's duration metadata, which can overshoot the real frame count by a frame
 * or two, and an overshoot is paid for with a repeated frame — frozen right
 * where the generated middle meets the anchor — while rounding down only cuts a
 * frame off the source.
 */
export const wholeClipFitFrames = (
    clipFrames: number | undefined,
    maxChunks: number,
): number => {
    const chunks = Math.min(
        maxChunks,
        Math.max(1, Math.floor(((clipFrames ?? TRIM_MIN) - 5) / CHUNK)),
    );
    return CHUNK * chunks + 5;
};

/**
 * The trim values the reference-row slider offers: `TRIM_NONE` first — the clip
 * reaches the run as it is — then the `17m+5` ladder the VAE freezes as it is.
 */
export const TRIM_MARKS: { value: number }[] = [
    { value: TRIM_NONE },
    ...Array.from(
        { length: (TRIM_TOP - TRIM_MIN) / TRIM_STEP + 1 },
        (_, rung) => ({ value: TRIM_MIN + rung * TRIM_STEP }),
    ),
];

/**
 * Snaps what the user asked for to what the row can really be cut to, so the
 * number on the slider is the number of frames the row holds: `TRIM_NONE` stays
 * off, anything else becomes the fit length the row is cut to, never past the
 * top rung.
 *
 * `latent` says which of the two mechanisms the row feeds and so which way to
 * round. A latent anchor freezes the region its clip is spliced into, so it
 * takes the rung at or above the ask (`anchorFitFrames`); a row that only
 * conditions the model takes the rung at or below it (`referenceFitFrames`),
 * because that is all the node will keep of a longer clip anyway. Both rungs
 * come from the same ladder, so flipping the toggle never leaves a stored value
 * off it.
 */
export const snapTrim = (frames: number, latent: boolean): number =>
    !frames || frames <= TRIM_NONE
        ? TRIM_NONE
        : Math.min(
            TRIM_TOP,
            latent ? anchorFitFrames(frames) : referenceFitFrames(frames),
        );

/**
 * The real video length for a `length` (seconds) slider value: snapped to the
 * 17k+5 frame grid exactly like the graph's ComfyMathExpression, with the
 * resulting latent slot count (17 frames = 5 slots, the trailing 5 frames = 2).
 */
export const anchorLengthInfo = (seconds: number): {
    frames: number;
    slots: number;
    audioSlots: number;
} => {
    const frames = snappedFrameCount(seconds);
    const slots = CHUNK_SLOTS * ((frames - 5) / CHUNK) + 2;
    const audioSlots = Math.round((frames * AUDIO_LATENT_FPS) / FPS);
    return { frames, slots, audioSlots };
};

/**
 * The frame spans a video anchor really covers, for the UI hint, or null when
 * the video is too short to host anchors. The two mechanisms place the same row
 * differently and the hint has to say which one is on:
 *
 * - the conditioning guide covers `guideStart..guideEnd` — the fitted clip from
 *   the frame index the node is handed, which for a row that only guides is the
 *   position as it was asked for;
 * - the latent anchor freezes `frozenStart..frozenEnd`, from the chunk boundary
 *   its slots line up with.
 *
 * The two also size the clip apart: the anchor takes the ladder rung at or
 * above the trim, the guide the one at or below it. Saying which span belongs to
 * which mechanism is what lets the frame-accurate overlap of a loop seam be read
 * off the hint rather than guessed at.
 */
export type TAnchorLayout = {
    /** First frame the conditioning guide covers. */
    guideStart: number;
    /** Last frame the conditioning guide covers. */
    guideEnd: number;
    /** First frame the latent anchor freezes. */
    frozenStart: number;
    /** Last frame the latent anchor freezes. */
    frozenEnd: number;
};

export const anchorLayoutFor = (
    lengthSeconds: number,
    position: number,
    trim: number,
    clipFrames?: number,
    latent = true,
): TAnchorLayout | null => {
    const plan = computeAnchorPlan(lengthSeconds, [
        // The mechanism the row switched on is what decides the geometry: the
        // two round the trim to opposite rungs and place the clip differently.
        // The spans below are read from whichever region comes out; the audio
        // window the entry may describe is not read: this reports spans.
        {
            kind: 'video',
            index: 0,
            position,
            trim,
            clipFrames,
            latent,
        },
    ]);
    const region = plan?.regions[0];
    if (!region) {
        return null;
    }
    return {
        guideStart: region.guideFrameIndex,
        guideEnd: region.guideFrameIndex + region.fitFrames - 1,
        frozenStart: region.frameStart,
        frozenEnd: region.frameStart + region.frameCover - 1,
    };
};

/**
 * The frame span an audio row's frozen window covers, for the UI hint, or null
 * when the position leaves no room in the stream. The window itself is counted
 * in audio slots (40 a second); the hint speaks frames, so an audio row and a
 * video row are read against the same ruler. An untrimmed row runs to the end
 * of the stream, whatever the length of its file is.
 */
export const anchorAudioLayoutFor = (
    lengthSeconds: number,
    position: number,
    seconds: number,
): { frozenStart: number; frozenEnd: number } | null => {
    const plan = computeAnchorPlan(lengthSeconds, [
        { kind: 'audio', index: 0, position, trim: 0, seconds, latent: true },
    ]);
    const region = plan?.regions[0];
    if (!region || !region.audio) {
        return null;
    }
    return {
        frozenStart: region.frameStart,
        frozenEnd: region.frameStart + region.frameCover - 1,
    };
};

export const computeAnchorPlan = (
    lengthSeconds: number,
    entries: TAnchorEntry[],
): TAnchorPlan | null => {
    const frames = snappedFrameCount(lengthSeconds);
    if (!entries.length || frames < 5 + CHUNK) {
        // A single chunk video has no interior slots to anchor into.
        return null;
    }
    const m = (frames - 5) / CHUNK;
    const slots = CHUNK_SLOTS * m + 2;
    const audioSlots = Math.round((frames * AUDIO_LATENT_FPS) / FPS);

    const regions: TAnchorRegion[] = [];
    entries.forEach((entry) => {
        const positionFrames = entry.position;
        if (entry.kind === 'audio') {
            // The audio stream has no chunk phase to line up with, so the
            // window sits where it was asked for. It runs to the end of the
            // stream when the row trimmed nothing, and any overshoot past that
            // end is cut off here rather than left for the splice to discover.
            const a0 = Math.round(positionFrames * AUDIO_VAE_RATIO);
            const wanted =
                entry.seconds && entry.seconds > 0
                    ? Math.ceil(entry.seconds * AUDIO_LATENT_FPS)
                    : audioSlots;
            const a1 = Math.min(audioSlots, a0 + wanted);
            const window = a1 > a0 ? ([a0, a1] as [number, number]) : null;
            regions.push({
                kind: 'audio',
                index: entry.index,
                latent: entry.latent,
                slotStart: 0,
                slotLen: 0,
                fitFrames: 0,
                guideFrameIndex: positionFrames,
                flush: false,
                frameStart: positionFrames,
                frameCover: window ? Math.round((a1 - a0) / AUDIO_VAE_RATIO) : 0,
                audio: window,
            });
            return;
        }
        if (entry.kind === 'image') {
            const slotStart =
                positionFrames >= frames - 5
                    ? slots - 1
                    : Math.min(
                        CHUNK_SLOTS * Math.round(positionFrames / CHUNK),
                        slots - 1,
                    );
            regions.push({
                kind: 'image',
                index: entry.index,
                latent: entry.latent,
                slotStart,
                slotLen: 1,
                fitFrames: 1,
                guideFrameIndex: positionFrames,
                flush: false,
                frameStart: 0,
                frameCover: 1,
                audio: null,
            });
            return;
        }

        const fitFrames =
            entry.trim > 0
                ? entry.latent
                    ? anchorFitFrames(entry.trim, m)
                    : referenceFitFrames(entry.trim, m)
                : wholeClipFitFrames(entry.clipFrames, m);
        // One region shape everywhere — at either end or in the middle. A
        // 17m+5 clip encodes to 5m+2 slots, and because FRAME_PER_TOKEN opens
        // every chunk with a 1-frame slot, those slots cover 17m+5 frames from
        // any chunk boundary. So the frozen span is always the clip the user
        // sized, and nothing has to be padded in or cut off to satisfy the
        // phase — which is what made the two ends disagree by five frames.
        const chunkCount = (fitFrames - 5) / CHUNK;
        const chunkIndex = Math.round(positionFrames / CHUNK);
        // A span that reaches the final frame runs flush to the last slot: its
        // own trailing 5-frame chunk is then the video's trailing chunk.
        const flush = positionFrames + fitFrames >= frames;
        const k = flush ? m - chunkCount : Math.min(chunkIndex, m - chunkCount);
        // Only a region that is spliced into the sampler latent has to start on
        // a chunk boundary. A clip handed to the model as conditioning carries
        // its own position: the node anchors it at `5/3 · frame_idx` on the
        // shared time axis, at any whole frame, and crops only its tail to the
        // grid. So a row that only guides starts exactly where it was asked to,
        // pushed back only by what still has to fit.
        const start = entry.latent
            ? CHUNK * k
            : Math.min(positionFrames, frames - fitFrames);

        const region: TAnchorRegion = {
            kind: 'video',
            index: entry.index,
            latent: entry.latent,
            slotStart: CHUNK_SLOTS * k,
            slotLen: CHUNK_SLOTS * chunkCount + 2,
            fitFrames,
            guideFrameIndex: start,
            flush,
            frameStart: start,
            frameCover: fitFrames,
            audio: null,
        };
        const a0 = Math.round(region.frameStart * AUDIO_VAE_RATIO);
        // The audio VAE quantizes to ceil(L·40/s) slots (800-sample hop at
        // 32 kHz); the window matches the frozen video span and is filled
        // with the clip's encoded audio (zero latents are not silence — they
        // decode to a hum). A row that carries no soundtrack freezes video
        // only: the sound of those frames is left to the model, which is what
        // makes freezing the whole run a job rather than a no-op.
        const a1 = Math.min(
            audioSlots,
            a0 + Math.ceil(region.frameCover * AUDIO_VAE_RATIO),
        );
        region.audio = !entry.noAudio && a1 > a0 ? [a0, a1] : null;
        regions.push(region);
    });

    return { frames, slots, audioSlots, regions };
};

/** Why a set of anchor regions should not be rendered at all. */
export type TAnchorProblem = {
    key: 'anchor_overlap' | 'anchor_no_room';
    params: Record<string, string | number>;
};

const anchorSpan = (region: TAnchorRegion): string =>
    `${region.guideFrameIndex}-${region.guideFrameIndex + region.frameCover - 1}`;

/**
 * Refuses a latent layout that would spend the render and quietly produce
 * nothing useful: anchors that overlap, or sit so close that no slot is left
 * between them to generate, and anchors that freeze both streams at once.
 *
 * The budget is the latent, so only the regions that really freeze slots spend
 * it. A guide row is planned with the same geometry — that is what makes the
 * guide land on the grid the sampler was trained on, sharing the fitted clip
 * with the anchor of the same row — but it reaches the model as conditioning
 * tokens, not as frozen frames, so guides may overlap each other or a latent
 * anchor, and a guide may cover every frame of the clip. That last layout is
 * ordinary for an IC LoRA that edits a clip through its guide: the guide is the
 * source video, or a blockout of it, and it spans the whole run.
 *
 * The two streams are checked apart, because they are two budgets. On the video
 * stream a region that starts where the previous one stops leaves no slot to
 * generate between them, so touching is refused. On the audio stream that is the
 * layout the user wants — one soundtrack handing over to the next — so only a
 * real overlap is.
 *
 * Running out of one stream is not a refusal on its own. A video frozen end to
 * end still leaves the model the soundtrack of a silent clip to write, and an
 * audio stream frozen end to end still leaves it the picture to render; either
 * is a job, and the anchor is exactly how the user hands over the half they
 * already have. The layout is refused only when the frozen video brings its own
 * sound with it, because then both streams are frozen and the sampler is asked
 * to produce a file it may not change.
 *
 * Latent positions are snapped to chunk boundaries and clamped to the clip, so
 * two anchors the user spread apart can end up sharing slots — and the later
 * replacement would simply win over the earlier one. Checking the plan rather
 * than the graph keeps the message about frames, which is what the UI shows.
 */
export const anchorPlanProblem = (
    plan: TAnchorPlan,
): TAnchorProblem | undefined => {
    const latent = plan.regions.filter((region) => region.latent);
    const windows = latent
        .filter((region) => !!region.audio)
        .sort((a, b) => a.audio![0] - b.audio![0]);

    const video = latent
        .filter((region) => region.slotLen > 0)
        .sort((a, b) => a.slotStart - b.slotStart);
    let free = plan.slots;
    let previous: TAnchorRegion | undefined;
    for (const region of video) {
        if (previous && region.slotStart <= previous.slotStart + previous.slotLen) {
            return {
                key: 'anchor_overlap',
                params: { a: anchorSpan(previous), b: anchorSpan(region) },
            };
        }
        free -= region.slotLen;
        previous = region;
    }

    let covered: TAnchorRegion | undefined;
    for (const region of windows) {
        const [a0] = region.audio as [number, number];
        if (covered && a0 < covered.audio![1]) {
            return {
                key: 'anchor_overlap',
                params: { a: anchorSpan(covered), b: anchorSpan(region) },
            };
        }
        if (!covered || (region.audio as [number, number])[1] > covered.audio![1]) {
            covered = region;
        }
    }

    if (free < 1) {
        // A run whose video is entirely frozen still has a job — writing the
        // soundtrack of a silent clip — but only while some of the audio stream
        // stays free. Once the same anchors bring their own sound into it as
        // well, both streams are frozen and the sampler is asked to render a
        // file it is not allowed to change.
        const audioFrozen = windows.some(
            (region) =>
                (region.audio as [number, number])[0] === 0 &&
                (region.audio as [number, number])[1] >= plan.audioSlots,
        );
        if (audioFrozen || video.some((region) => !!region.audio)) {
            return { key: 'anchor_no_room', params: { frames: plan.frames } };
        }
    }
    return undefined;
};

/** Stops the generation with the layout problem, if the plan has one. */
export const assertAnchorPlan = (plan: TAnchorPlan): void => {
    const problem = anchorPlanProblem(plan);
    if (problem) {
        throw new GenerationError(problem.key, problem.params);
    }
};

/** Reads the anchor position in frames (`keyframe_frame`), falling back to
 *  the legacy seconds field. */
export const anchorFrameOf = (v: TRefEntry): number =>
    v.keyframe_frame !== undefined
        ? v.keyframe_frame
        : Math.round((v.keyframe_position || 0) * 24);

/** Collects the entries with the `latent` flag from the form arrays, keeping
 *  the form-array index (needed to resolve the reference node's inputs when
 *  the second pass rebuilds the chain). */
export const collectLatentEntries = (
    images: TRefEntry[] | undefined,
    videos: TRefEntry[] | undefined,
    audios?: TRefEntry[] | undefined,
): TAnchorEntry[] => {
    const entries: TAnchorEntry[] = [];
    (images || []).forEach((v, idx) => {
        if (v.latent && v.image && !v.skip) {
            entries.push({
                kind: 'image',
                index: idx,
                position: anchorFrameOf(v),
                trim: 0,
                latent: true,
            });
        }
    });
    (videos || []).forEach((v, idx) => {
        if (v.latent && v.video && !v.skip) {
            entries.push({
                kind: 'video',
                index: idx,
                position: anchorFrameOf(v),
                trim: v.trim || 0,
                // What the browser measured when the file was picked; without
                // it a row with its trim off can only freeze the one chunk.
                clipFrames: v.frames,
                noAudio: !!v.no_audio,
                latent: true,
            });
        }
    });
    (audios || []).forEach((v, idx) => {
        if (v.latent && v.audio && !v.skip) {
            entries.push({
                kind: 'audio',
                index: idx,
                position: anchorFrameOf(v),
                // The trim of an audio row counts seconds; the plan keeps the
                // video rows' frames untouched.
                trim: 0,
                seconds: v.trim || 0,
                latent: true,
            });
        }
    });
    return entries;
};

/** Source image frames for an entry as connected on the reference node
 *  (after every transformation the Reference* handlers applied). Audio rows
 *  own no frames, so they have no source here. */
export const anchorSourceRef = (
    api: Workflow,
    refNodeID: string,
    entry: TAnchorEntry,
): NodeRef | undefined => {
    if (entry.kind === 'audio') {
        return undefined;
    }
    const key =
        entry.kind === 'image'
            ? 'ref_images.ref_image_' + entry.index
            : 'ref_videos.ref_video_' + entry.index;
    const input = api[refNodeID].inputs[key];
    return Array.isArray(input) ? (input as NodeRef) : undefined;
};

/** The audio of a reference row as connected on the reference node: the
 *  soundtrack of a video row (`ref_video_audios`, absent when the row has
 *  `no_audio`), or the standalone file of an audio row (`ref_audios`). */
export const anchorAudioRef = (
    api: Workflow,
    refNodeID: string,
    entryIndex: number,
    kind: 'video' | 'audio' = 'video',
): NodeRef | undefined => {
    const key =
        kind === 'audio'
            ? 'ref_audios.ref_audio_' + entryIndex
            : 'ref_video_audios.ref_video_audio_' + entryIndex;
    const input = api[refNodeID].inputs[key];
    return Array.isArray(input) ? (input as NodeRef) : undefined;
};

/**
 * Splices each region's clip audio into the audio stream at its planned
 * window. For the 4D audio latent the core splice nodes' `x` dimension is the
 * time axis. The grab side matches the video grab (tail for flush regions,
 * head otherwise) so audio and video anchors carry the same source segment;
 * the encoded latent is trimmed to the exact window so the stream length
 * never changes.
 *
 * The stream is assembled as an ordered list of segments — an uncovered gap,
 * then an encoded window, and so on — and every gap is sliced out of
 * `audioDest` itself. Cutting the gaps off a running prefix instead cannot
 * express a window that starts at slot 0: there is no gap to cut, so the whole
 * untouched stream stays in front of the window and the next gap cut then
 * drops both the original head and the window appended behind it — the start
 * anchor ends up frozen by the mask but never filled with its own audio.
 */
export const buildAudioSpliceChain = (
    api: Workflow,
    options: {
        audioDest: NodeRef;
        regions: TAnchorRegion[];
        audioSources: Map<TAnchorRegion, NodeRef>;
        audioVAERef: NodeRef;
        /** Total audio latent slots of the stream. */
        audioSlots: number;
    },
): NodeRef => {
    const { audioDest, regions, audioSources, audioVAERef } = options;

    const spliced = [...regions]
        .filter((region) => region.audio && audioSources.has(region))
        .sort((a, b) => (a.audio as Array<number>)[0] - (b.audio as Array<number>)[0]);
    if (!spliced.length) {
        return audioDest;
    }

    const graph: Workflow = {};
    const segments: NodeRef[] = [];

    /** A stretch of the stream no anchor covers, kept as the model made it. */
    const keep = (id: string, from: number, to: number) => {
        graph[id] = {
            inputs: {
                samples: audioDest,
                dim: 'x',
                index: from,
                amount: to - from,
            },
            class_type: 'LatentCut',
            _meta: { title: 'Keep Audio ' + from + '-' + to },
        };
        segments.push([id, 0]);
    };

    let cursor = 0;
    spliced.forEach((region, i) => {
        const [windowStart, windowEnd] = region.audio as [number, number];
        // Overlapping anchors merge: only the still-uncovered tail of the
        // window carries new audio, the way the video mask segments do.
        const a0 = Math.max(windowStart, cursor);
        const a1 = windowEnd;
        if (a1 <= a0) {
            return;
        }
        const source = audioSources.get(region) as NodeRef;
        if (a0 > cursor) {
            keep(':gap_' + i, cursor, a0);
        }
        // The grab matches the video grab (tail for flush regions, head
        // otherwise) so audio and video anchors carry the same source segment.
        // An audio row's source is the segment its own trim picked, already, so
        // its window comes off the head of that and is exactly as long as the
        // window.
        const grabSeconds =
            region.kind === 'audio'
                ? (a1 - a0) / AUDIO_LATENT_FPS
                : region.fitFrames / FPS;
        graph[':trim_' + i] = {
            inputs: {
                audio: source,
                start_index:
                    region.kind === 'video' && region.flush
                        ? -grabSeconds
                        : 0,
                duration: grabSeconds,
            },
            class_type: 'TrimAudioDuration',
            _meta: { title: 'Grab Anchor Audio' },
        };
        // Force the grab to exactly the window duration: TrimAudioDuration
        // silently clamps to the source length, and a short encoded latent
        // would desynchronize the whole audio stream (stream shorter than the
        // latent time axis the model was conditioned on). Silence padding
        // covers the chunk-snapping overshoot beyond the user's trim.
        graph[':sil_' + i] = {
            inputs: {
                duration: (a1 - a0) / AUDIO_LATENT_FPS,
                sample_rate: AUDIO_VAE_SAMPLE_RATE,
                channels: 2,
            },
            class_type: 'EmptyAudio',
            _meta: { title: 'Silence Pad' },
        };
        graph[':pad_' + i] = {
            inputs: {
                audio1: [':trim_' + i, 0],
                audio2: [':sil_' + i, 0],
                direction: 'after',
            },
            class_type: 'AudioConcat',
            _meta: { title: 'Pad Anchor Audio' },
        };
        graph[':fitw_' + i] = {
            inputs: {
                audio: [':pad_' + i, 0],
                start_index: 0,
                duration: (a1 - a0) / AUDIO_LATENT_FPS,
            },
            class_type: 'TrimAudioDuration',
            _meta: { title: 'Fit Anchor Audio Duration' },
        };
        graph[':enc_' + i] = {
            inputs: { audio: [':fitw_' + i, 0], vae: audioVAERef },
            class_type: 'VAEEncodeAudio',
            _meta: { title: 'Encode Anchor Audio' },
        };
        graph[':fit_' + i] = {
            inputs: {
                samples: [':enc_' + i, 0],
                dim: 'x',
                index: 0,
                amount: a1 - a0,
            },
            class_type: 'LatentCut',
            _meta: { title: 'Fit Anchor Audio Slots' },
        };
        segments.push([':fit_' + i, 0]);
        cursor = a1;
    });
    if (cursor < options.audioSlots) {
        keep(':tail', cursor, options.audioSlots);
    }

    let current: NodeRef = segments[0];
    for (let i = 1; i < segments.length; i++) {
        graph[':cat_' + i] = {
            inputs: { samples1: current, samples2: segments[i], dim: 'x' },
            class_type: 'LatentConcat',
            _meta: { title: 'Splice Audio Stream' },
        };
        current = [':cat_' + i, 0];
    }

    const base = insertGraph(api, graph);
    return [base + current[0], current[1]];
};

export type TAnchorEncodeSize =
    | { kind: 'runtime'; width: NodeRef; height: NodeRef }
    | { kind: 'static'; width: number; height: number };

/**
 * The shared anchor-clip fit chain: grab `fitFrames` (17m+5) frames from the
 * source segment side-aligned (tail for flush regions, head otherwise) and
 * pad with repeats to exactly that count. The SAME fitted frames feed both
 * MiniMaxH3AddGuide (whose own crop is then a no-op) and the latent splice,
 * so the conditioning token and the latent region always carry identical
 * frames — no duplicated fraction of a second at segment starts.
 *
 * The source has to hold all `fitFrames` frames, which is why the reference
 * row is cut to the rung the region works from rather than to the raw trim —
 * `anchorFitFrames` for a latent anchor, `referenceFitFrames` for one that only
 * conditions the model. Padding with repeats is a fallback for a clip that is
 * genuinely shorter, not a normal step: an interior region cuts its 5 pad
 * frames back off before freezing and never sees them, while a flush region
 * freezes every frame it gets and pads at the front — a shortfall there turns
 * into a held frame right where the generated middle meets the anchor, with the
 * anchor audio shifted along by the same number of frames.
 */
export const buildAnchorFitChain = (
    api: Workflow,
    options: {
        regions: TAnchorRegion[];
        sources: Map<TAnchorRegion, NodeRef>;
    },
): Map<TAnchorRegion, NodeRef> => {
    const fits = new Map<TAnchorRegion, NodeRef>();
    options.regions.forEach((region) => {
        const source = options.sources.get(region);
        if (!source || region.kind !== 'video') {
            return;
        }
        const base = insertGraph(api, {
            ':grab': {
                inputs: {
                    batch_index: region.flush ? -region.fitFrames : 0,
                    length: region.fitFrames,
                    image: source,
                },
                class_type: 'ImageFromBatch',
                _meta: { title: 'Grab Anchor Clip' },
            },
            ':expand': {
                inputs: {
                    image: [':grab', 0],
                    size: region.fitFrames,
                    method: region.flush ? 'repeat first' : 'repeat last',
                },
                class_type: 'ImageExpandBatch+',
                _meta: { title: 'Fit Anchor Clip' },
            },
        });
        fits.set(region, [base + ':expand', 0]);
    });
    return fits;
};

/**
 * Inserts the scale/encode/replace chain over the video stream of
 * `videoDest`, one sequence per plan region, fed by the shared fitted clip.
 * Returns the latent ref of the final ReplaceVideoLatentFrames.
 */
export const buildAnchorReplaceChain = (
    api: Workflow,
    options: {
        videoDest: NodeRef;
        regions: TAnchorRegion[];
        /** Fitted clips (videos) built by `buildAnchorFitChain`. */
        fits: Map<TAnchorRegion, NodeRef>;
        /** Source refs for single-image regions. */
        sources: Map<TAnchorRegion, NodeRef>;
        vaeRef: NodeRef;
        size: TAnchorEncodeSize;
    },
): NodeRef => {
    const { videoDest, regions, fits, sources, vaeRef, size } = options;

    let current: NodeRef = videoDest;

    regions.forEach((region) => {
        const fit = region.kind === 'video' ? fits.get(region) : sources.get(region);
        if (!fit) {
            return;
        }
        const graph: Workflow = {};
        let framesOut: NodeRef;
        if (region.kind === 'video') {
            // The fitted clip is exactly what the region freezes: a 17m+5 clip
            // encodes to the 5m+2 slots the region occupies, at any chunk
            // boundary, so the frames go in as they are.
            framesOut = fit;
        } else {
            graph[':first'] = {
                inputs: { batch_index: 0, length: 1, image: fit },
                class_type: 'ImageFromBatch',
                _meta: { title: 'Anchor Image' },
            };
            framesOut = [':first', 0];
        }

        graph[':scale'] = {
            inputs: {
                upscale_method: 'lanczos',
                width: size.width,
                height: size.height,
                crop: 'center',
                image: framesOut,
            },
            class_type: 'ImageScale',
            _meta: { title: 'Scale Anchor to Canvas' },
        };
        graph[':encode'] = {
            inputs: { pixels: [':scale', 0], vae: vaeRef },
            class_type: 'VAEEncode',
            _meta: { title: 'Encode Anchor Clip' },
        };
        graph[':replace'] = {
            inputs: {
                destination: current,
                source: [':encode', 0],
                index: region.slotStart,
            },
            class_type: 'ReplaceVideoLatentFrames',
            _meta: {
                title: 'Anchor Video Slots (' + region.slotStart + ')',
            },
        };

        const base = insertGraph(api, graph);
        current = [base + ':replace', 0];
    });

    return current;
};

/**
 * Inserts the mask graphs: a per-slot video mask batch (one constant image
 * per latent slot, white = denoise, black = frozen) and a single audio mask
 * image whose width is the audio latent time axis ([B,32,2,T] maps the mask
 * spatial axes onto (2, T)). Only the passed audio windows (regions whose
 * clip audio was actually spliced in) get frozen.
 */
export const buildAnchorMaskGraph = (
    api: Workflow,
    plan: TAnchorPlan,
    regions: TAnchorRegion[],
    audioWindows: Array<[number, number]>,
): { videoMask: NodeRef; audioMask: NodeRef } => {
    const graph: Workflow = {};

    // --- video mask: (slots, SLOT_MASK_SIZE, SLOT_MASK_SIZE) image batch ---
    const videoRegions = [...regions].sort(
        (a, b) => a.slotStart - b.slotStart,
    );
    const segments: Array<{ white: boolean; len: number }> = [];
    let cursor = 0;
    videoRegions.forEach((region) => {
        // Overlapping anchors merge: only the not-yet-covered tail of a
        // region adds a new frozen segment.
        const start = Math.max(region.slotStart, cursor);
        const end = Math.min(plan.slots, region.slotStart + region.slotLen);
        if (end <= start) {
            return;
        }
        if (start > cursor) {
            segments.push({ white: true, len: start - cursor });
        }
        segments.push({ white: false, len: end - start });
        cursor = end;
    });
    if (cursor < plan.slots) {
        segments.push({ white: true, len: plan.slots - cursor });
    }

    const imageRefs: NodeRef[] = [];
    segments.forEach((seg, i) => {
        graph[':seg_' + i] = {
            inputs: {
                width: SLOT_MASK_SIZE,
                height: SLOT_MASK_SIZE,
                batch_size: seg.len,
                color: seg.white ? 0xffffff : 0,
            },
            class_type: 'EmptyImage',
            _meta: { title: (seg.white ? 'Denoise slots ' : 'Frozen slots ') + i },
        };
        imageRefs.push([':seg_' + i, 0]);
    });
    let lastImage = imageRefs[0];
    for (let i = 1; i < imageRefs.length; i++) {
        graph[':batch_' + i] = {
            inputs: { image1: lastImage, image2: imageRefs[i] },
            class_type: 'ImageBatch',
            _meta: { title: 'Stack Slot Masks' },
        };
        lastImage = [':batch_' + i, 0];
    }
    graph[':vmask'] = {
        inputs: { image: lastImage, channel: 'red' },
        class_type: 'ImageToMask',
        _meta: { title: 'Video Slot Mask' },
    };

    // --- audio mask: SolidMask(width = audioSlots, height = 2), black rects ---
    graph[':abase'] = {
        inputs: { value: 1, width: plan.audioSlots, height: 2 },
        class_type: 'SolidMask',
        _meta: { title: 'Audio Mask Base' },
    };
    let audioRef: NodeRef = [':abase', 0];
    let rectIdx = 0;
    audioWindows.forEach(([a0, a1]) => {
        graph[':arect_' + rectIdx] = {
            inputs: { value: 1, width: a1 - a0, height: 2 },
            class_type: 'SolidMask',
            _meta: { title: 'Audio Freeze Window' },
        };
        graph[':acomp_' + rectIdx] = {
            inputs: {
                destination: audioRef,
                source: [':arect_' + rectIdx, 0],
                x: a0,
                y: 0,
                operation: 'subtract',
            },
            class_type: 'MaskComposite',
            _meta: { title: 'Subtract Audio Window' },
        };
        audioRef = [':acomp_' + rectIdx, 0];
        rectIdx++;
    });

    const base = insertGraph(api, graph);
    return {
        videoMask: [base + ':vmask', 0],
        audioMask: [base + (rectIdx > 0 ? ':acomp_' + (rectIdx - 1) : ':abase'), 0],
    };
};

/** The reference node's AV latent consumed by the pass 1 anchor chain.
 *  `pre` reuses fit/source graphs already built for the AddGuide chain, so
 *  both mechanisms splice identical frames. */
export const applyPass1LatentAnchors = (
    api: Workflow,
    control: controlType,
    plan: TAnchorPlan,
    entries: TAnchorEntry[],
    pre?: {
        fits: Map<TAnchorRegion, NodeRef>;
        sources: Map<TAnchorRegion, NodeRef>;
    },
): void => {
    const {
        node_id: refNodeID,
        sampler_node_id: samplerNodeID,
        resolution_node_id: resolutionNodeID,
        vae_node_id: vaeNodeID,
    } = control;
    if (!refNodeID || !samplerNodeID || !resolutionNodeID || !vaeNodeID) {
        return;
    }

    // Only entries that actually requested the latent anchor get spliced.
    const regions = plan.regions.filter(
        (region) =>
            region.latent &&
            entries.some((e) => e.kind === region.kind && e.index === region.index),
    );
    if (!regions.length) {
        return;
    }

    const separateGraph: Workflow = {
        ':separate': {
            inputs: { av_latent: [refNodeID, 1] },
            class_type: 'LTXVSeparateAVLatent',
            _meta: { title: 'Separate AV Latent' },
        },
    };
    const sepBase = insertGraph(api, separateGraph);
    const videoDest: NodeRef = [sepBase + ':separate', 0];
    const audioDest: NodeRef = [sepBase + ':separate', 1];

    let fits = pre?.fits;
    let sources = pre?.sources;
    if (!fits || !sources) {
        const localSources = new Map<TAnchorRegion, NodeRef>();
        const sourceMap = new Map<TAnchorRegion, NodeRef>();
        regions.forEach((region) => {
            const entry = entries.find(
                (e) => e.kind === region.kind && e.index === region.index,
            );
            if (!entry) {
                return;
            }
            const ref = anchorSourceRef(api, refNodeID, entry);
            if (!ref) {
                return;
            }
            if (region.kind === 'video') {
                sourceMap.set(region, ref);
            } else {
                localSources.set(region, ref);
            }
        });
        fits = buildAnchorFitChain(api, { regions, sources: sourceMap });
        sources = localSources;
    }

    const replaced = buildAnchorReplaceChain(api, {
        videoDest,
        regions,
        fits,
        sources,
        vaeRef: [vaeNodeID, 0],
        size: {
            kind: 'runtime',
            width: [resolutionNodeID, 0],
            height: [resolutionNodeID, 1],
        },
    });

    // Splice the clips' soundtracks into the audio stream so the frozen
    // windows carry real audio (zero latents would decode to a hum).
    const audioSources = new Map<TAnchorRegion, NodeRef>();
    regions.forEach((region) => {
        if (!region.audio) {
            return;
        }
        const ref = anchorAudioRef(
            api,
            refNodeID,
            region.index,
            region.kind === 'audio' ? 'audio' : 'video',
        );
        if (ref) {
            audioSources.set(region, ref);
        }
    });
    const audioWindows: Array<[number, number]> = regions
        .filter((region) => region.audio && audioSources.has(region))
        .map((region) => region.audio as [number, number]);

    let audioLatent: NodeRef = audioDest;
    if (audioWindows.length && control.audio_vae_node_id) {
        audioLatent = buildAudioSpliceChain(api, {
            audioDest,
            regions,
            audioSources,
            audioVAERef: [control.audio_vae_node_id, 0],
            audioSlots: plan.audioSlots,
        });
    }

    const { videoMask, audioMask } = buildAnchorMaskGraph(
        api,
        plan,
        regions,
        audioWindows,
    );

    const maskGraph: Workflow = {
        ':vmasked': {
            inputs: { samples: replaced, mask: videoMask },
            class_type: 'SetLatentNoiseMask',
            _meta: { title: 'Mask Video Slots' },
        },
        ':concat': {
            inputs: {
                video_latent: [':vmasked', 0],
                audio_latent: audioWindows.length
                    ? [':amasked', 0]
                    : audioLatent,
            },
            class_type: 'LTXVConcatAVLatent',
            _meta: { title: 'Rejoin AV Latent' },
        },
    };
    if (audioWindows.length) {
        maskGraph[':amasked'] = {
            inputs: { samples: audioLatent, mask: audioMask },
            class_type: 'SetLatentNoiseMask',
            _meta: { title: 'Mask Audio Slots' },
        };
    }
    const maskBase = insertGraph(api, maskGraph);

    api[samplerNodeID].inputs.latent_image = [maskBase + ':concat', 0];
};
