import { describe, expect, it } from 'vitest';
import {
    anchorLayoutFor,
    anchorLengthInfo,
    KEYFRAME_MAX_FRAME,
} from '../../controls/MiniMaxH3LatentAnchor';
import {
    loopJoinOverlap,
    loopJoinState,
    loopRows,
    loopSetupProblem,
    loopSourceVideo,
    snapLoopOverlap,
} from './loopSetup';

describe('loop source video', () => {
    it('takes the first filled row', () => {
        expect(loopSourceVideo([{ video: '' }, { video: 'a.mp4' }])).toBe(
            'a.mp4',
        );
    });

    it('is null when the tab holds no video', () => {
        expect(loopSourceVideo(undefined)).toBeNull();
        expect(loopSourceVideo([])).toBeNull();
        expect(loopSourceVideo([{ video: '' }])).toBeNull();
    });
});

describe('loop rows', () => {
    it('cuts the same clip in two, tail first', () => {
        const [head, tail] = loopRows('a.mp4', 39);
        expect(head.video).toBe('a.mp4');
        expect(tail.video).toBe('a.mp4');
        // The clip's tail is frozen at the start of the bridge...
        expect(head).toMatchObject({
            trim: 39,
            last: true,
            latent: true,
            keyframe: false,
            keyframe_frame: 0,
            skip: false,
            skip_chat: false,
        });
        // ... and its head at the end, shown to the sampler twice.
        expect(tail).toMatchObject({
            trim: 39,
            last: false,
            latent: true,
            keyframe: true,
            keyframe_frame: KEYFRAME_MAX_FRAME,
            skip: false,
            skip_chat: true,
        });
    });

    it('never leaves a row flagged as a duplicate reference', () => {
        // Both rows already reach the model as anchors; wiring them in as
        // references too would only ask the model to restate the clip.
        expect(loopRows('a.mp4', 22).map((row) => row.reference)).toEqual([
            false, false,
        ]);
    });
});

describe('overlap ladder', () => {
    it('keeps a ladder value as it is', () => {
        expect(snapLoopOverlap(22)).toBe(22);
        expect(snapLoopOverlap(39)).toBe(39);
        expect(snapLoopOverlap(719)).toBe(719);
    });

    it('rounds a typed value to the nearest rung', () => {
        expect(snapLoopOverlap(30)).toBe(22);
        expect(snapLoopOverlap(31)).toBe(39);
    });

    it('stays on the ladder at both ends', () => {
        expect(snapLoopOverlap(1)).toBe(22);
        expect(snapLoopOverlap(9999)).toBe(719);
    });
});

describe('join seam', () => {
    it('scales the overlap by the interpolation', () => {
        // 22 frozen frames become 44 frames of the rendered bridge, and that is
        // the seam Video join has to crossfade.
        expect(
            loopJoinOverlap({ overlap: 22, length: 5, interpolation: 2 }),
        ).toBe(44);
    });

    it('uses the ladder length even for a typed overlap', () => {
        expect(
            loopJoinOverlap({ overlap: 30, length: 5, interpolation: 2 }),
        ).toBe(44);
    });
});

describe('join state', () => {
    it('fills an empty tab with the source and both seam sliders', () => {
        expect(loopJoinState({}, 'a.mp4', 44)).toMatchObject({
            videos: [{ video: 'a.mp4' }],
            overlap: 44,
            loop_overlap: 44,
            loop: true,
        });
    });

    it('writes the first slot only and keeps everything else', () => {
        const stored = {
            videos: [{ video: '' }, { video: 'b.mp4' }],
            correct_brightness: false,
        };
        expect(loopJoinState(stored, 'a.mp4', 44)).toEqual({
            videos: [{ video: 'a.mp4', skip: false }, { video: 'b.mp4' }],
            correct_brightness: false,
            overlap: 44,
            loop_overlap: 44,
            loop: true,
        });
    });

    it('un-skips the slot it fills', () => {
        // A row the user skipped for the join that was open then would silently
        // drop the source from this one.
        const filled = loopJoinState(
            { videos: [{ video: 'old.mp4', skip: true }] },
            'a.mp4',
            44,
        );
        expect(filled.videos).toEqual([{ video: 'a.mp4', skip: false }]);
    });
});

describe('bridge layout', () => {
    it('accepts a bridge with room between the two anchors', () => {
        expect(
            loopSetupProblem({ overlap: 22, length: 5, interpolation: 1 }),
        ).toBeNull();
    });

    it('refuses a bridge that cannot host both anchors', () => {
        expect(
            loopSetupProblem({ overlap: 22, length: 1, interpolation: 1 }),
        ).toMatchObject({ key: 'errors.anchor_overlap' });
    });

    it('refuses an interpolation the bridge is too short to render', () => {
        // Below 2 seconds the RIFE insert is skipped, so the seam the join was
        // given would not exist in the file.
        expect(
            loopSetupProblem({ overlap: 22, length: 1.5, interpolation: 2 }),
        ).toMatchObject({
            key: 'errors.loop_interpolation_needs_length',
            params: { length: 2 },
        });
    });

    it('puts both frozen regions flush with the ends of the bridge', () => {
        // The whole point of the layout: every frame the seam crossfades is a
        // frame the bridge was told to start (or to end) with.
        for (const length of [3, 5, 12, 30]) {
            const { frames } = anchorLengthInfo(length);
            const head = anchorLayoutFor(length, 0, 22);
            const tail = anchorLayoutFor(length, KEYFRAME_MAX_FRAME, 22);
            expect([head?.frozenStart, tail?.frozenEnd]).toEqual([
                0,
                frames - 1,
            ]);
        }
    });
});
