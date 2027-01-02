import { describe, expect, it } from 'vitest';
import { controlType } from '../../redux/config';
import {
    anchorAudioLayoutFor,
    anchorFitFrames,
    anchorLayoutFor,
    anchorLengthInfo,
    anchorPlanProblem,
    applyPass1LatentAnchors,
    clipFramesOf,
    collectLatentEntries,
    computeAnchorPlan,
    referenceFitFrames,
    snapTrim,
    TAnchorEntry,
    TRIM_MARKS,
    TRIM_MIN,
    TRIM_NONE,
    TRIM_TOP,
    wholeClipFitFrames,
} from './MiniMaxH3LatentAnchor';
import { applyLatentUpscale } from './MiniMaxH3LatentUpscaleHandler';
import { keyframeHandler } from './MiniMaxH3KeyframeHandler';
import type { TRefEntry } from './MiniMaxH3KeyframeHandler';

// length = 5s -> 120 raw frames -> snapped to 124 (17*7+5)
// slots = 5*7+2 = 37, audio slots = round(124*40/24) = 207
describe('computeAnchorPlan', () => {
    it('video region snaps to chunk boundaries', () => {
        const plan = computeAnchorPlan(5, [
            { kind: 'video', index: 0, position: 48, trim: 34, latent: true },
        ]);
        expect(plan).not.toBeNull();
        expect(plan!.frames).toBe(124);
        expect(plan!.slots).toBe(37);
        expect(plan!.audioSlots).toBe(207);
        const region = plan!.regions[0];
        expect(region.slotStart).toBe(15);
        // 39 frames (two chunks plus the trailing 5) occupy 2*5+2 slots at any
        // position: the region is never padded up or cut back to fit the phase.
        expect(region.slotLen).toBe(12);
        // Shared clip fit is always 17m+5 (identical for guide and latent).
        expect(region.fitFrames).toBe(39);
        expect(region.frameCover).toBe(39);
        expect(region.guideFrameIndex).toBe(51);
        expect(region.audio).toEqual([85, 150]);
    });

    it('only the latent anchor snaps the row to the chunk grid', () => {
        // The grid belongs to the splice, not to the model: AddGuide anchors a
        // clip at 5/3 · frame_idx on the shared time axis for any whole frame
        // index at all, and crops only the clip's tail to 17m+5. So the same row
        // without the latent toggle sits where the user put it and is cut to the
        // rung the node would keep of a longer clip anyway.
        const anchor = computeAnchorPlan(5, [
            { kind: 'video', index: 0, position: 48, trim: 34, latent: true },
        ])!.regions[0];
        const guide = computeAnchorPlan(5, [
            { kind: 'video', index: 0, position: 48, trim: 34, latent: false },
        ])!.regions[0];
        // The anchor starts on a chunk boundary and takes the rung above its
        // ask, because the region it freezes has to be covered by the clip.
        expect(anchor.guideFrameIndex).toBe(51);
        expect(anchor.fitFrames).toBe(39);
        expect(guide.guideFrameIndex).toBe(48);
        expect(guide.frameStart).toBe(48);
        expect(guide.fitFrames).toBe(22);
        expect(guide.frameCover).toBe(22);

        // The guide is pushed back only by what still has to fit: a clip the
        // node cannot fit inside the video stops the run instead of cropping.
        const pushed = computeAnchorPlan(5, [
            { kind: 'video', index: 0, position: 120, trim: 34, latent: false },
        ])!.regions[0];
        expect(pushed.guideFrameIndex).toBe(102);
        expect(pushed.guideFrameIndex + pushed.frameCover).toBe(124);
    });

    it('end-of-video video region runs flush to the last slot', () => {
        const plan = computeAnchorPlan(5, [
            { kind: 'video', index: 1, position: 115, trim: 22, latent: true },
        ]);
        const region = plan!.regions[0];
        expect(region.slotStart).toBe(30);
        expect(region.slotLen).toBe(7);
        expect(region.fitFrames).toBe(22);
        expect(region.guideFrameIndex).toBe(102);
        expect(region.flush).toBe(true);
        expect(region.frameStart).toBe(102);
        expect(region.frameCover).toBe(22);
        expect(region.audio).toEqual([170, 207]);
    });

    it('a clip ending on the very last frame runs flush', () => {
        // length 6s -> 158 frames (17*9+5); an anchor at frame 119 with trim 34
        // spans exactly 119..157, so its last frame IS the video's last frame.
        // This is the loop-bridge layout: the bridge's tail anchor has to run
        // to the end, or the seam keeps 5 generated frames after it.
        const plan = computeAnchorPlan(6, [
            { kind: 'video', index: 0, position: 119, trim: 34, latent: true },
        ]);
        const region = plan!.regions[0];
        expect(plan!.frames).toBe(158);
        expect(region.flush).toBe(true);
        expect(region.slotStart).toBe(35);
        expect(region.slotLen).toBe(12);
        expect(region.slotStart + region.slotLen).toBe(plan!.slots);
        expect(region.frameStart).toBe(119);
        expect(region.frameCover).toBe(39);
        expect(region.frameStart + region.frameCover).toBe(plan!.frames);
        // The audio window runs to the end of the stream as well.
        expect(region.audio).toEqual([198, 263]);
    });

    it('the frozen span is the clip length at every position', () => {
        // One region shape everywhere, so the length the trim slider picks is
        // the length that gets frozen — at the head, in the middle and at the
        // tail. That is what lets a single overlap number serve both seams of a
        // bridge between two clips.
        [0, 48, 85].forEach((position) => {
            const plan = computeAnchorPlan(5, [
                { kind: 'video', index: 0, position, trim: 34, latent: true },
            ]);
            const region = plan!.regions[0];
            expect(region.frameCover).toBe(region.fitFrames);
            expect(region.slotLen).toBe(5 * ((region.fitFrames - 5) / 17) + 2);
            expect(region.slotStart + region.slotLen).toBeLessThanOrEqual(
                plan!.slots,
            );
        });
        // The tail case lands on the very last frame and the very last slot.
        const tail = computeAnchorPlan(5, [
            { kind: 'video', index: 0, position: 85, trim: 34, latent: true },
        ])!;
        expect(tail.regions[0].frameStart + tail.regions[0].frameCover).toBe(124);
        expect(tail.regions[0].slotStart + tail.regions[0].slotLen).toBe(37);
        expect(tail.regions[0].audio).toEqual([142, 207]);
    });

    it('trim=0 falls back to one chunk while the clip is unmeasured', () => {
        const plan = computeAnchorPlan(5, [
            { kind: 'video', index: 0, position: 24, trim: 0, latent: true },
        ]);
        const region = plan!.regions[0];
        expect(region.fitFrames).toBe(22);
        expect(region.slotStart).toBe(5);
        expect(region.slotLen).toBe(7);
    });

    it('trim=0 freezes the clip the browser measured', () => {
        // A 5 s clip (120 frames) into a 10 s run: the anchor takes the clip,
        // rounded down to a length the VAE encodes as it is — 17·6+5 = 107 —
        // and the rest of the run is left to generate.
        const plan = computeAnchorPlan(10, [
            {
                kind: 'video',
                index: 0,
                position: 0,
                trim: 0,
                clipFrames: 120,
                latent: true,
            },
        ])!;
        const region = plan.regions[0];
        expect(region.fitFrames).toBe(107);
        expect(region.frameCover).toBe(107);
        expect(region.slotLen).toBe(5 * 6 + 2);
        expect(plan.slots - region.slotLen).toBeGreaterThan(0);
        expect(anchorLayoutFor(10, 0, 0, 120)).toEqual({
            guideStart: 0,
            guideEnd: 106,
            frozenStart: 0,
            frozenEnd: 106,
        });
    });

    it('a clip longer than the run is clamped to the run', () => {
        // 20 s of footage into a 5 s run: the region cannot be longer than the
        // latent it is spliced into, whatever the file says.
        const plan = computeAnchorPlan(5, [
            {
                kind: 'video',
                index: 0,
                position: 0,
                trim: 0,
                clipFrames: 480,
                latent: true,
            },
        ])!;
        expect(plan.regions[0].fitFrames).toBe(plan.frames);
    });

    it('a silent row freezes video only', () => {
        // `no_audio` is not just "do not splice the soundtrack": the region
        // claims no audio window at all, so the sound of the frozen frames
        // stays the model's to write.
        const withSound = computeAnchorPlan(5, [
            { kind: 'video', index: 0, position: 0, trim: 34, latent: true },
        ])!;
        const silent = computeAnchorPlan(5, [
            {
                kind: 'video',
                index: 0,
                position: 0,
                trim: 34,
                noAudio: true,
                latent: true,
            },
        ])!;
        expect(withSound.regions[0].audio).toEqual([0, 65]);
        expect(silent.regions[0].audio).toBeNull();
    });

    it('single images anchor one slot and freeze no audio', () => {
        const plan = computeAnchorPlan(5, [
            { kind: 'image', index: 2, position: 36, trim: 0, latent: true },
            { kind: 'image', index: 3, position: 120, trim: 0, latent: true },
        ]);
        expect(plan!.regions[0].slotStart).toBe(10);
        expect(plan!.regions[0].slotLen).toBe(1);
        expect(plan!.regions[0].audio).toBeNull();
        // Image guides keep their exact frame position.
        expect(plan!.regions[0].guideFrameIndex).toBe(36);
        // End positions land on the very last slot.
        expect(plan!.regions[1].slotStart).toBe(36);
    });

    it('a standalone audio row freezes an audio window and no video slot', () => {
        // 24 frames in, two seconds long: a0 = 24·5/3 = 40 slots, 80 slots wide.
        const plan = computeAnchorPlan(5, [
            {
                kind: 'audio',
                index: 0,
                position: 24,
                trim: 0,
                seconds: 2,
                latent: true,
            },
        ]);
        const region = plan!.regions[0];
        expect(region.audio).toEqual([40, 120]);
        // The audio stream is a second budget: the video latent is untouched,
        // which is what keeps every video-side chain away from this region.
        expect(region.slotLen).toBe(0);
        expect(region.fitFrames).toBe(0);
        // The hint speaks frames, and 2 s at 24 fps is 48 of them.
        expect(region.frameStart).toBe(24);
        expect(region.frameCover).toBe(48);
        expect(anchorAudioLayoutFor(5, 24, 2)).toEqual({
            frozenStart: 24,
            frozenEnd: 71,
        });
    });

    it('an untrimmed audio row runs to the end of the stream', () => {
        const plan = computeAnchorPlan(5, [
            { kind: 'audio', index: 0, position: 0, trim: 0, latent: true },
        ]);
        // The file is longer than the run; the window ends with the stream.
        expect(plan!.regions[0].audio).toEqual([0, 207]);
        expect(anchorAudioLayoutFor(5, 0, 0)).toEqual({
            frozenStart: 0,
            frozenEnd: 123,
        });
    });

    it('an audio window past the end of the stream freezes nothing', () => {
        // The position slider reaches far past a short run; a window with no
        // slots left in front of it is dropped rather than wrapping around.
        const plan = computeAnchorPlan(5, [
            {
                kind: 'audio',
                index: 0,
                position: 200,
                trim: 0,
                seconds: 5,
                latent: true,
            },
        ]);
        expect(plan!.regions[0].audio).toBeNull();
        expect(anchorAudioLayoutFor(5, 200, 5)).toBeNull();
    });

    it('rejects videos shorter than two temporal chunks', () => {
        // length 0.2s -> raw 5 -> snapped 5 -> a single lead chunk
        expect(
            computeAnchorPlan(0.2, [
                { kind: 'video', index: 0, position: 0, trim: 17, latent: true },
            ]),
        ).toBeNull();
    });

    it('seamless-loop layout: head anchor + end anchor + free middle', () => {
        // length 7s -> snapped 175 frames (17*10+5) -> 52 slots, 292 audio slots
        const plan = computeAnchorPlan(7, [
            { kind: 'video', index: 0, position: 0, trim: 48, latent: true },
            { kind: 'video', index: 1, position: 120, trim: 48, latent: true },
        ]);
        expect(plan!.frames).toBe(175);
        expect(plan!.slots).toBe(52);
        expect(plan!.audioSlots).toBe(292);
        const [head, tail] = plan!.regions;
        // 48 frames snap up to 3 chunks; the fitted clip is 17m+5 = 56 frames.
        expect(head.slotStart).toBe(0);
        expect(head.slotLen).toBe(17);
        expect(head.fitFrames).toBe(56);
        expect(head.guideFrameIndex).toBe(0);
        expect(head.flush).toBe(false);
        // The end anchor runs flush to the last slot.
        expect(tail.slotStart).toBe(35);
        expect(tail.slotLen).toBe(17);
        expect(tail.fitFrames).toBe(56);
        expect(tail.guideFrameIndex).toBe(119);
        expect(tail.flush).toBe(true);
        expect(tail.audio).toEqual([198, 292]);
        expect(head.audio).toEqual([0, 94]);
        // Both seams duplicate the same number of frames, so Video join takes
        // one overlap value for the whole composite.
        expect(head.frameCover).toBe(tail.frameCover);
    });
});

describe('anchorPlanProblem', () => {
    it('accepts a head anchor, an end anchor and a free middle', () => {
        const plan = computeAnchorPlan(7, [
            { kind: 'video', index: 0, position: 0, trim: 48, latent: true },
            { kind: 'video', index: 1, position: 120, trim: 48, latent: true },
        ])!;
        expect(anchorPlanProblem(plan)).toBeUndefined();
    });

    it('catches anchors that snap onto the same slots', () => {
        // The second anchor is 34 frames in, which is chunk 2 — inside the
        // 56-frame region the first one opened. Positions snap, so the user can
        // spread two anchors apart and still collide them.
        const plan = computeAnchorPlan(6, [
            { kind: 'video', index: 0, position: 0, trim: 51, latent: true },
            { kind: 'video', index: 1, position: 34, trim: 34, latent: true },
        ])!;
        expect(anchorPlanProblem(plan)).toEqual({
            key: 'anchor_overlap',
            params: { a: '0-55', b: '34-72' },
        });
    });

    it('catches an anchor that freezes the whole clip and its sound', () => {
        // length 2s -> 56 frames (17*3+5) -> 17 slots: a trim that fills the
        // clip freezes every slot, and the row brings its own soundtrack into
        // every audio slot with it, so nothing is left to render.
        const plan = computeAnchorPlan(2, [
            { kind: 'video', index: 0, position: 0, trim: 120, latent: true },
        ])!;
        expect(plan.slots).toBe(17);
        expect(anchorPlanProblem(plan)).toEqual({
            key: 'anchor_no_room',
            params: { frames: 56 },
        });
    });

    it('lets a silent clip be frozen end to end', () => {
        // The same layout with `no_audio`: the picture arrives as it was, and
        // the whole audio stream stays the model's to write — that is a job,
        // not a no-op, and it is how a silent video gets its soundtrack.
        const plan = computeAnchorPlan(2, [
            {
                kind: 'video',
                index: 0,
                position: 0,
                trim: 120,
                noAudio: true,
                latent: true,
            },
        ])!;
        expect(plan.regions[0].slotLen).toBe(plan.slots);
        expect(anchorPlanProblem(plan)).toBeUndefined();
    });

    it('refuses it when a silent row is paired with a full audio anchor', () => {
        // Video frozen by the silent row, audio frozen by the file: both
        // streams are pinned, and the sampler has no degrees of freedom left.
        const plan = computeAnchorPlan(2, [
            {
                kind: 'video',
                index: 0,
                position: 0,
                trim: 120,
                noAudio: true,
                latent: true,
            },
            {
                kind: 'audio',
                index: 0,
                position: 0,
                trim: 0,
                latent: true,
            },
        ])!;
        expect(plan.regions[1].audio).toEqual([0, plan.audioSlots]);
        expect(anchorPlanProblem(plan)).toEqual({
            key: 'anchor_no_room',
            params: { frames: 56 },
        });
    });

    it('lets a guide cover the whole clip', () => {
        // The same layout without the latent toggle: the row is handed to
        // MiniMaxH3AddGuide as conditioning and freezes nothing, so there is no
        // latent to run out of. This is an IC LoRA editing a clip through its
        // guide — the guide IS the source video, or a blockout of it.
        const plan = computeAnchorPlan(2, [
            { kind: 'video', index: 0, position: 0, trim: 120, latent: false },
        ])!;
        expect(plan.regions[0].slotLen).toBe(plan.slots);
        expect(anchorPlanProblem(plan)).toBeUndefined();
    });

    it('lets guides overlap each other and a latent anchor', () => {
        // Conditioning tokens stack; only the frozen regions spend slots, so
        // the budget — and the collision the later replacement would hide — is
        // counted over the latent rows alone.
        const rows: Omit<TAnchorEntry, 'latent'>[] = [
            { kind: 'video', index: 0, position: 0, trim: 51 },
            { kind: 'video', index: 1, position: 34, trim: 34 },
            { kind: 'video', index: 2, position: 48, trim: 34 },
        ];
        const plan = computeAnchorPlan(6, [
            { ...rows[0], latent: false },
            { ...rows[1], latent: false },
            { ...rows[2], latent: true },
        ])!;
        expect(anchorPlanProblem(plan)).toBeUndefined();
        // The same three rows with the latent toggle on collide as before, so
        // the check still guards what it is for.
        const collided = computeAnchorPlan(6, [
            { ...rows[0], latent: true },
            { ...rows[1], latent: true },
            { ...rows[2], latent: true },
        ])!;
        expect(anchorPlanProblem(collided)).toEqual({
            key: 'anchor_overlap',
            params: { a: '0-55', b: '34-72' },
        });
    });

    it('catches two audio anchors fighting for the same slots', () => {
        // The second file starts 1.5 s in while the first one is still playing
        // until 2 s; the later splice would silently lose its overlap.
        const plan = computeAnchorPlan(5, [
            {
                kind: 'audio',
                index: 0,
                position: 0,
                trim: 0,
                seconds: 2,
                latent: true,
            },
            {
                kind: 'audio',
                index: 1,
                position: 36,
                trim: 0,
                seconds: 1,
                latent: true,
            },
        ])!;
        expect(anchorPlanProblem(plan)).toEqual({
            key: 'anchor_overlap',
            params: { a: '0-47', b: '36-59' },
        });
    });

    it('lets one audio file hand over to the next exactly where it stopped', () => {
        // Adjacent windows are the layout, not a collision: the audio budget is
        // a timeline, and a soundtrack may continue where the previous ended.
        const plan = computeAnchorPlan(5, [
            {
                kind: 'audio',
                index: 0,
                position: 0,
                trim: 0,
                seconds: 2,
                latent: true,
            },
            {
                kind: 'audio',
                index: 1,
                position: 48,
                trim: 0,
                seconds: 2,
                latent: true,
            },
        ])!;
        expect(plan.regions.map((r) => r.audio)).toEqual([
            [0, 80],
            [80, 160],
        ]);
        expect(anchorPlanProblem(plan)).toBeUndefined();
    });

    it('freezing the whole audio stream is a layout, not a clip with no room', () => {
        // Using a recording as the soundtrack one for one is the point of an
        // audio anchor: the video rule (leave a slot to generate) is the video
        // budget's, and an audio row spends none of it.
        const plan = computeAnchorPlan(2, [
            { kind: 'audio', index: 0, position: 0, trim: 0, latent: true },
        ])!;
        expect(plan.regions[0].audio).toEqual([0, 93]);
        expect(anchorPlanProblem(plan)).toBeUndefined();
    });

    it('lets an audio anchor and a video anchor coexist', () => {
        // The video anchor freezes its clip and the audio that comes with it
        // (frames 0-55, slots 0-94); the audio row starts past that, so the two
        // budgets stay apart. Two streams, checked apart, each still its own.
        const plan = computeAnchorPlan(7, [
            { kind: 'video', index: 0, position: 0, trim: 48, latent: true },
            {
                kind: 'audio',
                index: 0,
                position: 68,
                trim: 0,
                seconds: 3,
                latent: true,
            },
        ])!;
        expect(plan.regions.map((r) => r.audio)).toEqual([
            [0, 94],
            [113, 233],
        ]);
        expect(anchorPlanProblem(plan)).toBeUndefined();
    });
});

describe('collectLatentEntries', () => {
    it('keeps only non-skipped latent entries with their form index', () => {
        const images: TRefEntry[] = [
            { image: 'a.png', latent: false },
            { image: 'b.png', latent: true },
            { image: 'c.png', latent: true, skip: true },
        ];
        const videos: TRefEntry[] = [
            { video: 'd.mp4', latent: true, trim: 51, keyframe_position: 3 },
            {
                video: 'e.mp4',
                latent: true,
                trim: 0,
                keyframe_frame: 100,
                // measured from the file, and silent: the anchor takes the clip
                // itself and leaves the soundtrack to the model
                frames: 168,
                no_audio: true,
            },
        ];
        const audios: TRefEntry[] = [
            { audio: 'f.mp3', latent: true, trim: 2, keyframe_frame: 24 },
            { audio: 'g.mp3', latent: true, skip: true },
        ];
        const entries = collectLatentEntries(images, videos, audios);
        expect(entries).toEqual([
            {
                kind: 'image',
                index: 1,
                position: 0,
                trim: 0,
                latent: true,
            },
            // legacy seconds fall back to frames
            {
                kind: 'video',
                index: 0,
                position: 72,
                trim: 51,
                clipFrames: undefined,
                noAudio: false,
                latent: true,
            },
            {
                kind: 'video',
                index: 1,
                position: 100,
                trim: 0,
                clipFrames: 168,
                noAudio: true,
                latent: true,
            },
            // An audio row's trim counts seconds, and it keeps them: the plan
            // reads `seconds`, never `trim`, for this kind.
            {
                kind: 'audio',
                index: 0,
                position: 24,
                trim: 0,
                seconds: 2,
                latent: true,
            },
        ]);
    });
});

const control: controlType = {
    id: 'handle',
    field: '',
    node_id: '105:104',
    guider_node_id: '105:16',
    vae_node_id: '105:11',
    audio_vae_node_id: '105:24',
    sampler_node_id: '105:14',
    resolution_node_id: '115',
};

const makeApi = (): Record<string, any> => ({
    '105:14': {
        inputs: {
            guider: ['105:16', 0],
            latent_image: ['105:104', 1],
        },
        class_type: 'SamplerCustomAdvanced',
    },
    '105:16': {
        inputs: { model: ['137', 0], conditioning: ['105:104', 0] },
        class_type: 'BasicGuider',
    },
    '105:104': {
        inputs: {
            prompt: 'test prompt',
            clip: ['105:13', 0],
            vae: ['105:11', 0],
            audio_vae: ['105:24', 0],
            length: ['105:107', 1],
            width: ['115', 0],
            height: ['115', 1],
            'ref_videos.ref_video_0': ['300', 0],
            'ref_video_audios.ref_video_audio_0': ['300', 1],
        },
        class_type: 'MiniMaxH3ReferenceToVideo',
    },
    '115': { inputs: { multiple: 32 }, class_type: 'ResolutionSelector' },
    '105:10': {
        inputs: { samples: ['105:14', 0] },
        class_type: 'VAEDecode',
    },
    '105:23': {
        inputs: { samples: ['105:14', 0] },
        class_type: 'VAEDecodeAudio',
    },
});

const findNodes = (api: Record<string, any>, classType: string) =>
    Object.values(api).filter((n) => n.class_type === classType);

/**
 * Simulates the audio chain the splice builds and returns the slot count of
 * the latent fed to the audio SetLatentNoiseMask: the separate node holds the
 * untouched stream, LatentCut keeps `amount` slots from `index` of its input,
 * LatentConcat sums its two inputs. A cut whose input is the audio VAE is the
 * encoded window itself, so its own `amount` is the window length.
 */
const audioStreamSlots = (api: Record<string, any>, streamSlots: number) => {
    const audioMasked = Object.values(api).find((n: any) => {
        if (n.class_type !== 'SetLatentNoiseMask') {
            return false;
        }
        // The video mask comes from an ImageToMask, the audio one from a mask.
        const mask = api[n.inputs.mask[0]];
        return mask && mask.class_type !== 'ImageToMask';
    });
    expect(audioMasked).toBeTruthy();
    const lengthOf = (ref: any, depth = 0): number => {
        if (!Array.isArray(ref) || depth > 60) {
            return 0;
        }
        const node = api[ref[0]];
        if (!node) {
            return streamSlots;
        }
        switch (node.class_type) {
            case 'LTXVSeparateAVLatent':
                return streamSlots;
            case 'LatentCut': {
                const parent = node.inputs.samples;
                if (api[parent[0]]?.class_type === 'VAEEncodeAudio') {
                    return node.inputs.amount;
                }
                return Math.max(
                    0,
                    Math.min(
                        node.inputs.amount,
                        lengthOf(parent, depth + 1) - node.inputs.index,
                    ),
                );
            }
            case 'LatentConcat':
                return (
                    lengthOf(node.inputs.samples1, depth + 1) +
                    lengthOf(node.inputs.samples2, depth + 1)
                );
            case 'SetLatentNoiseMask':
                return lengthOf(node.inputs.samples, depth + 1);
            default:
                return 0;
        }
    };
    return lengthOf((audioMasked as any).inputs.samples);
};

/** Builds a graph for the given [keyframe_frame, trim] anchors at length 6s. */
const anchorApiFor = (specs: Array<[number, number]>) => {
    const api = makeApi();
    const videos = specs.map(([frame, trim], idx) => {
        api['105:104'].inputs['ref_videos.ref_video_' + idx] = [
            '' + (300 + idx),
            0,
        ];
        api['105:104'].inputs['ref_video_audios.ref_video_audio_' + idx] = [
            '' + (300 + idx),
            1,
        ];
        return {
            video: 'v' + idx + '.mp4',
            latent: true,
            trim,
            keyframe_frame: frame,
        };
    });
    const entries = collectLatentEntries([], videos);
    const plan = computeAnchorPlan(6, entries)!;
    applyPass1LatentAnchors(api, control, plan, entries);
    return { api, plan };
};

describe('applyPass1LatentAnchors', () => {
    it('splices the clip into the sampler latent with both stream masks', () => {
        const api = makeApi();
        const entries = collectLatentEntries(
            [],
            [
                {
                    video: 'd.mp4',
                    latent: true,
                    trim: 22,
                    keyframe_frame: 115,
                },
            ],
        );
        const plan = computeAnchorPlan(5, entries)!;
        applyPass1LatentAnchors(api, control, plan, entries);

        const separate = findNodes(api, 'LTXVSeparateAVLatent');
        expect(separate.length).toBe(1);
        const concat = findNodes(api, 'LTXVConcatAVLatent');
        expect(concat.length).toBe(1);

        const replace = findNodes(api, 'ReplaceVideoLatentFrames');
        expect(replace.length).toBe(1);
        expect(replace[0].inputs.index).toBe(30);

        // The clip encodes to exactly the slots the region occupies, so no
        // video LatentCut follows the encode at all.
        expect(findNodes(api, 'LatentCut').length).toBe(2);
        expect(findNodes(api, 'ImageBatch').length).toBe(1); // mask segments

        const grab = findNodes(api, 'ImageFromBatch');
        expect(
            grab.some((n) => n.inputs.batch_index === -22 && n.inputs.length === 22),
        ).toBe(true);
        const expand = findNodes(api, 'ImageExpandBatch+');
        expect(expand.length).toBe(1);
        expect(expand[0].inputs.size).toBe(22);
        expect(expand[0].inputs.method).toBe('repeat first');

        const masked = findNodes(api, 'SetLatentNoiseMask');
        expect(masked.length).toBe(2);

        // Flush window [170, 207) == stream end: no audio tail concat.
        expect(findNodes(api, 'VAEEncodeAudio').length).toBe(1);
        const audioTrim = findNodes(api, 'TrimAudioDuration');
        expect(audioTrim.length).toBe(2);
        expect(audioTrim[0].inputs.start_index).toBeCloseTo(-22 / 24);
        expect(audioTrim[0].inputs.duration).toBeCloseTo(22 / 24);
        // Window forced to exact duration (silence pad + trim).
        const silence = findNodes(api, 'EmptyAudio');
        expect(silence[0].inputs.duration).toBeCloseTo(37 / 40);
        expect(findNodes(api, 'AudioConcat').length).toBe(1);
        expect(findNodes(api, 'LatentConcat').length).toBe(1);
        const rects = findNodes(api, 'SolidMask').filter((n) => n.inputs.width === 37);
        expect(rects.length).toBe(1);
        expect(findNodes(api, 'MaskComposite')[0].inputs.x).toBe(170);

        const scale = findNodes(api, 'ImageScale');
        expect(scale[0].inputs.width).toEqual(['115', 0]);
        expect(scale[0].inputs.height).toEqual(['115', 1]);

        expect(api['105:14'].inputs.latent_image).toEqual([
            expect.stringContaining(':concat'),
            0,
        ]);
    });

    it('builds per-slot mask segments around the region', () => {
        const api = makeApi();
        const entries = collectLatentEntries(
            [],
            [
                {
                    video: 'd.mp4',
                    latent: true,
                    trim: 34,
                    keyframe_frame: 48,
                },
            ],
        );
        const plan = computeAnchorPlan(5, entries)!;
        applyPass1LatentAnchors(api, control, plan, entries);

        // Region [15..27): white 15, black 12, white 10.
        const batches = findNodes(api, 'EmptyImage').map((n) => n.inputs.batch_size);
        expect(batches).toEqual([15, 12, 10]);

        const cut = findNodes(api, 'LatentCut').filter((n) => n.inputs.dim === 't');
        expect(cut.length).toBe(0);

        // The shared fit is 17m+5 = 39 frames (head grab here) and all of them
        // go into the encode: nothing is trimmed off or padded on.
        const grab = findNodes(api, 'ImageFromBatch').filter(
            (n) => n.inputs.length === 39,
        );
        expect(grab.length).toBe(1);
        expect(grab[0].inputs.batch_index).toBe(0);
        const expand = findNodes(api, 'ImageExpandBatch+');
        expect(expand.length).toBe(1);
        expect(expand[0].inputs.size).toBe(39);
        expect(expand[0].inputs.method).toBe('repeat last');
        // Two joins for the three mask segments: before, the region, after.
        expect(findNodes(api, 'ImageBatch').length).toBe(2);

        const composite = findNodes(api, 'MaskComposite');
        expect(composite.length).toBe(1);
        expect(composite[0].inputs.x).toBe(85);
        const solids = findNodes(api, 'SolidMask');
        expect(solids.some((n) => n.inputs.width === 207)).toBe(true);
        expect(
            solids.some((n) => n.inputs.width === 150 - 85 && n.inputs.height === 2),
        ).toBe(true);

        // Window [85, 150): audio is spliced and the original tail re-joined;
        // the three cuts are the prefix, the encoded window and the suffix.
        expect(findNodes(api, 'VAEEncodeAudio').length).toBe(1);
        expect(findNodes(api, 'LatentConcat').length).toBe(2);
        expect(findNodes(api, 'LatentCut').length).toBe(3);
    });

    // The mask graph freezes every planned window whether or not the splice
    // wrote audio into it, so a chain that loses or duplicates a stretch of
    // the stream leaves a frozen hole: the start anchor of a loop bridge (a
    // window that begins at slot 0, with no gap in front of it) used to be
    // exactly that. The stream length is the invariant that catches it.
    const lengthCases: Array<{ name: string; specs: Array<[number, number]> }> =
        [
            { name: 'start anchor only', specs: [[0, 34]] },
            { name: 'end anchor only', specs: [[119, 34]] },
            { name: 'both ends of a loop bridge', specs: [[0, 34], [119, 34]] },
            { name: 'overlapping anchors', specs: [[0, 51], [34, 34]] },
        ];
    lengthCases.forEach(({ name, specs }) => {
        it('splices ' + name + ' without changing the audio stream length', () => {
            const { api, plan } = anchorApiFor(specs);
            expect(plan.frames).toBe(158);
            expect(plan.audioSlots).toBe(263);
            expect(audioStreamSlots(api, plan.audioSlots)).toBe(263);
        });
    });

    it('splices the start anchor into the head of the stream, not behind it', () => {
        const { api } = anchorApiFor([[0, 34]]);
        // No gap in front of a window that starts at slot 0.
        expect(
            findNodes(api, 'LatentCut').filter(
                (n) => n.inputs.dim === 'x' && n.inputs.index === 0,
            ).length,
        ).toBe(1); // only the cut that sizes the encoded window itself
        // The first thing concatenated is the window; the untouched stream
        // follows it, so the anchor audio really lands at the head.
        const first = findNodes(api, 'LatentConcat').find((n) =>
            String(n.inputs.samples1[0]).includes(':fit_'),
        );
        expect(first).toBeTruthy();
    });
    it('splices a standalone audio row without touching the video stream', () => {
        const api = makeApi();
        api['105:104'].inputs['ref_audios.ref_audio_0'] = ['320', 0];
        const entries = collectLatentEntries([], [], [
            { audio: 'song.mp3', latent: true, trim: 2, keyframe_frame: 24 },
        ]);
        const plan = computeAnchorPlan(5, entries)!;
        applyPass1LatentAnchors(api, control, plan, entries);

        // No frames to fit, encode or splice: only the audio stream is touched.
        expect(findNodes(api, 'ReplaceVideoLatentFrames').length).toBe(0);
        expect(findNodes(api, 'ImageExpandBatch+').length).toBe(0);
        expect(findNodes(api, 'VAEEncode').length).toBe(0);

        // Window [40, 120): the untouched head, the encoded two seconds, the
        // untouched tail — and the stream comes out the length it went in.
        const grabs = findNodes(api, 'TrimAudioDuration');
        expect(grabs[0].inputs.start_index).toBe(0);
        expect(grabs[0].inputs.duration).toBeCloseTo(2);
        expect(audioStreamSlots(api, plan.audioSlots)).toBe(207);
        const composite = findNodes(api, 'MaskComposite');
        expect(composite.length).toBe(1);
        expect(composite[0].inputs.x).toBe(40);
        expect(
            findNodes(api, 'SolidMask').some((n) => n.inputs.width === 80),
        ).toBe(true);

        // The video mask stays all-denoise: nothing is frozen there.
        const segments = findNodes(api, 'EmptyImage');
        expect(segments.map((n) => n.inputs.batch_size)).toEqual([37]);
        expect(segments[0].inputs.color).toBe(0xffffff);
        expect(api['105:14'].inputs.latent_image).toEqual([
            expect.stringContaining(':concat'),
            0,
        ]);
    });
    it('splices no sound at all for a silent row', () => {
        // The graph side of `no_audio`: with no window to freeze, the audio
        // stream goes to the sampler exactly as the conditioning node made it,
        // and only the video stream carries a mask.
        const api = makeApi();
        const entries = collectLatentEntries([], [
            {
                video: 'silent.mp4',
                latent: true,
                no_audio: true,
                trim: 34,
                keyframe_frame: 48,
            },
        ]);
        const plan = computeAnchorPlan(5, entries)!;
        applyPass1LatentAnchors(api, control, plan, entries);

        expect(findNodes(api, 'VAEEncodeAudio').length).toBe(0);
        expect(findNodes(api, 'TrimAudioDuration').length).toBe(0);
        expect(findNodes(api, 'MaskComposite').length).toBe(0);
        expect(findNodes(api, 'SetLatentNoiseMask').length).toBe(1);
    });
});

describe('applyLatentUpscale — anchor re-application', () => {
    it('re-encodes the anchor at the upscaled size and rewires the concat', () => {
        const api = makeApi();
        const refVideos: TRefEntry[] = [
            { video: 'd.mp4', latent: true, trim: 22, keyframe_frame: 115 },
        ];

        applyLatentUpscale(
            api,
            { enabled: true, megapixels: 1, steps: 3, sampler: 'er_sde', seed: 1 },
            { ...control, video_vae_decode_node_id: '105:10', audio_vae_decode_node_id: '105:23' },
            {
                refVideos,
                aspectRatio: '16:9 (Widescreen)',
                baseMP: 0.4,
                targetMP: 1,
                length: 5,
            },
        );

        // The upscale graph's separate/upscale/concat plus one anchor chain.
        const replace = findNodes(api, 'ReplaceVideoLatentFrames');
        expect(replace.length).toBe(1);
        expect(replace[0].inputs.index).toBe(30);

        const separate = findNodes(api, 'LTXVSeparateAVLatent');
        expect(separate.length).toBe(1);
        const concat = findNodes(api, 'LTXVConcatAVLatent');
        expect(concat.length).toBe(1);

        // The upscaled chain encodes at a static (upscaled) pixel size.
        const scale = findNodes(api, 'ImageScale');
        expect(typeof scale[0].inputs.width).toBe('number');
        expect(scale[0].inputs.width).toBeGreaterThan(768);

        expect(concat[0].inputs.video_latent[0]).toContain(':vmask');
        expect(concat[0].inputs.audio_latent[0]).toContain(':amask');
        expect(findNodes(api, 'SetLatentNoiseMask').length).toBe(2);
    });

    it('re-splices a standalone audio anchor onto the upscaled stream', () => {
        // The upscale pass drops the mask, so the audio window has to come back
        // too — and it comes back alone, with no video chain rebuilt for it.
        const api = makeApi();
        api['105:104'].inputs['ref_audios.ref_audio_0'] = ['320', 0];
        applyLatentUpscale(
            api,
            { enabled: true, megapixels: 1, steps: 3, sampler: 'er_sde', seed: 1 },
            {
                ...control,
                video_vae_decode_node_id: '105:10',
                audio_vae_decode_node_id: '105:23',
            },
            {
                refAudios: [
                    { audio: 'song.mp3', latent: true, trim: 2, keyframe_frame: 24 },
                ],
                aspectRatio: '16:9 (Widescreen)',
                baseMP: 0.4,
                targetMP: 1,
                length: 5,
            },
        );

        expect(findNodes(api, 'ReplaceVideoLatentFrames').length).toBe(0);
        expect(findNodes(api, 'VAEEncodeAudio').length).toBe(1);
        const concat = findNodes(api, 'LTXVConcatAVLatent');
        expect(concat[0].inputs.audio_latent[0]).toContain(':amask');
        expect(concat[0].inputs.video_latent[0]).toContain(':vmask');
        const composite = findNodes(api, 'MaskComposite');
        expect(composite[0].inputs.x).toBe(40);
    });
});

describe('UI hint helpers', () => {
    it('anchorFitFrames quantizes trim to 17m+5', () => {
        expect(anchorFitFrames(0)).toBe(22);
        expect(anchorFitFrames(17)).toBe(22);
        expect(anchorFitFrames(30)).toBe(39);
        expect(anchorFitFrames(48)).toBe(56);
        // clamped by the video's chunk count
        expect(anchorFitFrames(48, 3)).toBe(56);
        expect(anchorFitFrames(120, 3)).toBe(56);
        // Never shorter than the requested trim: the reference row is cut to
        // this length so the fit chain never has to repeat frames, which a
        // flush region would freeze along with everything else.
        [1, 17, 22, 30, 34, 51, 68].forEach((trim) =>
            expect(anchorFitFrames(trim)).toBeGreaterThanOrEqual(trim),
        );
    });

    it('referenceFitFrames takes the rung the conditioning nodes keep', () => {
        // Both nodes that consume a conditioning clip crop it down to 17m+5
        // themselves — AddGuide over the batch it is handed, ReferenceToVideo
        // over each ref_videos entry after capping it at the video's length.
        // So the frames past the rung below the ask are never the model's.
        expect(referenceFitFrames(34)).toBe(22);
        expect(referenceFitFrames(39)).toBe(39);
        expect(referenceFitFrames(100)).toBe(90);
        expect(referenceFitFrames(107)).toBe(107);
        // clamped by the video's chunk count
        expect(referenceFitFrames(120, 3)).toBe(56);
        // Never below the one chunk, which is what a short or unmeasured clip
        // can always offer.
        expect(referenceFitFrames(1)).toBe(TRIM_MIN);
        expect(referenceFitFrames(21)).toBe(TRIM_MIN);
        // Never above the rung the anchor would take, and never further below
        // the ask than a single chunk — the grid is the price, the direction is
        // the choice.
        [1, 17, 22, 30, 34, 51, 68].forEach((trim) => {
            expect(referenceFitFrames(trim)).toBeLessThanOrEqual(
                anchorFitFrames(trim),
            );
            expect(referenceFitFrames(trim)).toBeGreaterThan(trim - 17);
        });
    });

    it('snapTrim keeps the slider on what the row can be cut to', () => {
        // Off stays off — that is the whole clip reaching the run.
        expect(snapTrim(0, true)).toBe(TRIM_NONE);
        expect(snapTrim(-5, false)).toBe(TRIM_NONE);
        // Anything else lands on a rung, which is the length the row is cut to,
        // so the number on the slider is the number of frames the row holds.
        expect(snapTrim(1, true)).toBe(TRIM_MIN);
        expect(snapTrim(17, true)).toBe(TRIM_MIN);
        expect(snapTrim(30, true)).toBe(39);
        expect(snapTrim(34, true)).toBe(39);
        expect(snapTrim(720, true)).toBe(TRIM_TOP);
        expect(snapTrim(5000, true)).toBe(TRIM_TOP);
        // A row that only conditions the model is cut to the rung below its
        // ask, because that is all the node will keep of a longer clip.
        expect(snapTrim(34, false)).toBe(22);
        expect(snapTrim(39, false)).toBe(39);
        expect(snapTrim(100, false)).toBe(90);
        expect(snapTrim(720, false)).toBe(TRIM_TOP);
        expect(snapTrim(5000, false)).toBe(TRIM_TOP);
        // A rung fed back in is stable either way, so the slider walks the
        // ladder one step at a time whichever toggle the row has on.
        TRIM_MARKS.forEach((mark) => {
            expect(snapTrim(mark.value, true)).toBe(mark.value);
            expect(snapTrim(mark.value, false)).toBe(mark.value);
        });
        expect(TRIM_MARKS[0]).toEqual({ value: TRIM_NONE });
        expect(TRIM_MARKS[1]).toEqual({ value: TRIM_MIN });
        expect(TRIM_MARKS.at(-1)).toEqual({ value: TRIM_TOP });
    });

    it('clipFramesOf converts a measured duration at the tab frame rate', () => {
        expect(clipFramesOf(2)).toBe(48);
        // Metadata rounds a clip's length up or down a hair; the anchor takes
        // the nearest frame count and then rounds down to a rung anyway.
        expect(clipFramesOf(5.008)).toBe(120);
    });

    it('wholeClipFitFrames rounds a measured clip down to a rung', () => {
        // 120 frames is 6 full chunks plus 8 frames of overshoot: the anchor
        // takes the 6, because padding the region to the next rung would repeat
        // frames the clip never had — and a repeated frame at the seam is frozen.
        expect(wholeClipFitFrames(120, 14)).toBe(107);
        // Exactly a rung stays exactly that rung.
        expect(wholeClipFitFrames(107, 14)).toBe(107);
        // Clamped to what the run can host, and never below the one chunk a
        // short or unmeasured clip can always offer.
        expect(wholeClipFitFrames(480, 7)).toBe(124);
        expect(wholeClipFitFrames(12, 7)).toBe(22);
        expect(wholeClipFitFrames(undefined, 7)).toBe(22);
    });

    it('anchorLengthInfo mirrors the graph length math', () => {
        expect(anchorLengthInfo(5)).toEqual({
            frames: 124,
            slots: 37,
            audioSlots: 207,
        });
        expect(anchorLengthInfo(7)).toEqual({
            frames: 175,
            slots: 52,
            audioSlots: 292,
        });
        // raw 144 frames (144 % 17 = 8) snap up to 158 — Python-style modulo
        expect(anchorLengthInfo(6).frames).toBe(158);
        expect(anchorLengthInfo(0)).toEqual({
            frames: 5,
            slots: 2,
            audioSlots: 8,
        });
    });

    it('anchorLayoutFor reports the guide span and the frozen span', () => {
        // trim 48 fits a 56-frame clip and freezes all 56 of them, at the head
        // as well as at the tail — the two spans always agree.
        expect(anchorLayoutFor(7, 0, 48)).toEqual({
            guideStart: 0,
            guideEnd: 55,
            frozenStart: 0,
            frozenEnd: 55,
        });
        // A flush anchor ends on the last frame of the video.
        expect(anchorLayoutFor(7, 120, 48)).toEqual({
            guideStart: 119,
            guideEnd: 174,
            frozenStart: 119,
            frozenEnd: 174,
        });
        // The same row without the latent toggle reports its own geometry: the
        // frame it was asked for, and the shorter clip the conditioning node
        // will keep. The hint reads one of the two, never a blend.
        expect(anchorLayoutFor(7, 120, 48, undefined, false)).toEqual({
            guideStart: 120,
            guideEnd: 158,
            frozenStart: 120,
            frozenEnd: 158,
        });
        // too short for anchors
        expect(anchorLayoutFor(0.2, 0, 17)).toBeNull();
    });
});

describe('keyframeHandler — shared fit chain and grid-snapped guides', () => {
    it('a video guide that only guides sits where asked, cut to its rung', () => {
        const api = makeApi();
        const images: TRefEntry[] = [
            { image: 'a.png', keyframe: true, keyframe_frame: 40 },
        ];
        const videos: TRefEntry[] = [
            { video: 'd.mp4', keyframe: true, trim: 34, keyframe_frame: 48 },
        ];
        api['105:104'].inputs['ref_images.ref_image_0'] = ['299', 0];

        keyframeHandler(api, images, videos, [], control, { length: 5 });

        const guides = findNodes(api, 'MiniMaxH3AddGuide');
        expect(guides.length).toBe(2);
        // Video guide: the frame the row asked for, off a clip cut to 22 — the
        // rung at or below the trim, which is all the node would keep of a
        // longer batch anyway. Snapping this row to the anchor's grid and rung
        // is what used to make a 34-frame trim freeze 39 frames of video.
        const videoGuide = guides.find((n) =>
            String(n.inputs.image).includes('expand') ||
            (Array.isArray(n.inputs.image) &&
                String(n.inputs.image[0]).includes('expand')),
        );
        expect(videoGuide).toBeTruthy();
        expect(videoGuide.inputs.frame_idx).toBe(48);
        const grab = findNodes(api, 'ImageFromBatch').find(
            (n) => n.inputs.length === 22,
        );
        expect(grab).toBeTruthy();
        // Image guide keeps its exact position and raw source.
        const imageGuide = guides.find(
            (n) => !Array.isArray(n.inputs.image) ||
                !String(n.inputs.image[0]).includes('expand'),
        );
        expect(imageGuide.inputs.frame_idx).toBe(40);
        expect(imageGuide.inputs.image).toEqual(['299', 0]);
        // No latent anchor requested: sampler latent untouched.
        expect(api['105:14'].inputs.latent_image).toEqual(['105:104', 1]);
    });

    it('a guide sharing its row with a latent anchor keeps the anchor grid', () => {
        // The conditioning token and the frozen region have to be the same
        // frames at the same place — that agreement is what stopped the flashes
        // and the duplicated segment. So on such a row the guide moves on the
        // anchor's grid and takes the anchor's rung, whatever the two would
        // each have chosen alone.
        const api = makeApi();
        const videos: TRefEntry[] = [
            {
                video: 'd.mp4',
                keyframe: true,
                latent: true,
                trim: 34,
                keyframe_frame: 48,
            },
        ];

        keyframeHandler(api, [], videos, [], control, { length: 5 });

        expect(findNodes(api, 'MiniMaxH3AddGuide')[0].inputs.frame_idx).toBe(51);
        expect(
            findNodes(api, 'ImageFromBatch').some((n) => n.inputs.length === 39),
        ).toBe(true);
    });

    it('renders guides that cover the whole clip when nothing is anchored', () => {
        // IC-LoRA work: the guide is the clip being edited, or a blockout of
        // it, so the guides span every frame — while no row asks for the latent
        // anchor. The latent budget is not theirs to spend, and this layout used
        // to stop the run with `anchor_no_room` before a node was inserted.
        const api = makeApi();
        const videos: TRefEntry[] = [
            { video: 'src.mp4', keyframe: true, trim: 120, keyframe_frame: 0 },
            {
                video: 'blockout.mp4',
                keyframe: true,
                trim: 120,
                keyframe_frame: 0,
            },
        ];
        api['105:104'].inputs['ref_videos.ref_video_1'] = ['301', 0];

        keyframeHandler(api, [], videos, [], control, { length: 2 });

        expect(findNodes(api, 'MiniMaxH3AddGuide').length).toBe(2);
        // Nothing was frozen: the sampler still gets the conditioning node's
        // own latent, so every slot of the clip is left to generate.
        expect(api['105:14'].inputs.latent_image).toEqual(['105:104', 1]);

        // The same trim with the latent toggle on still freezes the whole clip.
        expect(() =>
            keyframeHandler(
                makeApi(),
                [],
                [
                    {
                        video: 'src.mp4',
                        latent: true,
                        trim: 120,
                        keyframe_frame: 0,
                    },
                ],
                [],
                control,
                { length: 2 },
            ),
        ).toThrow('anchor_no_room');
    });

    it('a standalone audio row guides with its soundtrack alone', () => {
        // AddGuide's second source: a file anchored at a frame index, cropped by
        // the node to what is left of the video, with no frames to encode.
        const api = makeApi();
        api['105:104'].inputs['ref_audios.ref_audio_0'] = ['320', 0];
        const audios: TRefEntry[] = [
            { audio: 'voice.mp3', keyframe: true, keyframe_frame: 48 },
        ];

        keyframeHandler(api, [], [], audios, control, { length: 5 });

        const guides = findNodes(api, 'MiniMaxH3AddGuide');
        expect(guides.length).toBe(1);
        expect(guides[0].inputs.audio).toEqual(['320', 0]);
        expect(guides[0].inputs.image).toBeUndefined();
        // The audio grid has no chunk lattice to snap to, so the frame the user
        // asked for is the frame the node is given.
        expect(guides[0].inputs.frame_idx).toBe(48);
        // A guide alone freezes nothing.
        expect(api['105:14'].inputs.latent_image).toEqual(['105:104', 1]);
    });

    it('an audio anchor and an audio guide of one row agree on the position', () => {
        const api = makeApi();
        api['105:104'].inputs['ref_audios.ref_audio_0'] = ['320', 0];
        const audios: TRefEntry[] = [
            {
                audio: 'voice.mp3',
                keyframe: true,
                latent: true,
                trim: 2,
                keyframe_frame: 24,
            },
        ];

        keyframeHandler(api, [], [], audios, control, { length: 5 });

        expect(findNodes(api, 'MiniMaxH3AddGuide')[0].inputs.frame_idx).toBe(24);
        // Same window the guide is conditioning towards: [40, 120) frozen.
        expect(findNodes(api, 'MaskComposite')[0].inputs.x).toBe(40);
        expect(api['105:14'].inputs.latent_image).toEqual([
            expect.stringContaining(':concat'),
            0,
        ]);
    });
});
