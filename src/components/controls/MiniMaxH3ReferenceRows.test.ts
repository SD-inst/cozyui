import { describe, expect, it } from 'vitest';
import { NodeRef, Workflow } from '../../api/graph';
import { anchorSourceRef } from './MiniMaxH3LatentAnchor';
import {
    applyReferenceAudios,
    applyReferenceImages,
    applyReferenceVideos,
    TReferenceScaling,
    TReferenceVideoRow,
} from './MiniMaxH3ReferenceRows';

// The conditioning node the rows are wired into; `ref_*` keys are written
// straight into it, which is also where the anchor machinery reads back.
const COND = '105:104';

const makeApi = (): Workflow => ({
    [COND]: { inputs: {}, class_type: 'MiniMaxH3ReferenceToVideo' },
});

const idsOf = (api: Workflow, classType: string): string[] =>
    Object.keys(api).filter((id) => api[id].class_type === classType);

const nodeAt = (api: Workflow, ref: unknown) => {
    expect(Array.isArray(ref)).toBe(true);
    return api[(ref as NodeRef)[0]];
};

/** The `ref_image_size` / `ref_megapixels` pair as the graph sees it. */
const scaling = (mode: string, megapixels = 0.8): TReferenceScaling => ({
    mode,
    megapixels,
});

const videoRow = (over: Partial<TReferenceVideoRow> = {}): TReferenceVideoRow => ({
    video: 'clip.mp4',
    no_audio: false,
    trim: 34,
    last: false,
    ...over,
});

describe('applyReferenceImages', () => {
    it('wires every row into the conditioning slot of its array index', () => {
        const api = makeApi();
        applyReferenceImages(
            api,
            COND,
            [
                { image: 'a.png' },
                { image: 'b.png', skip: true },
                { image: 'c.png' },
            ],
            scaling('max'),
        );
        // The skipped row keeps its slot empty rather than shifting the rows
        // after it: the guide and anchor collectors address slots by index.
        expect(Object.keys(api[COND].inputs).sort()).toEqual([
            'ref_images.ref_image_0',
            'ref_images.ref_image_2',
        ]);
        expect(idsOf(api, 'LoadImage').length).toBe(2);
    });

    it('scales a plain reference row when the size knob is on', () => {
        const api = makeApi();
        applyReferenceImages(api, COND, [{ image: 'a.png' }], scaling('scale'));

        const [scaleId] = idsOf(api, 'ImageScaleToTotalPixels');
        expect(scaleId).toBeTruthy();
        expect(api[scaleId].inputs.resolution_steps).toBe(32);

        const wired = nodeAt(api, api[COND].inputs['ref_images.ref_image_0']);
        expect(wired.class_type).toBe('ComfySwitchNode');
        expect(wired.inputs.on_true).toEqual([scaleId, 0]);
        expect(wired.inputs.on_false).toEqual([idsOf(api, 'LoadImage')[0], 0]);
    });

    it('carries a latent anchor image at its natural size', () => {
        const api = makeApi();
        applyReferenceImages(
            api,
            COND,
            [{ image: 'a.png', latent: true }],
            scaling('scale'),
        );
        expect(idsOf(api, 'ImageScaleToTotalPixels').length).toBe(0);
        expect(api[COND].inputs['ref_images.ref_image_0']).toEqual([
            idsOf(api, 'LoadImage')[0],
            0,
        ]);
    });
});

describe('applyReferenceVideos', () => {
    it('cuts a conditioning row to the rung the node keeps, not the slider value', () => {
        const api = makeApi();
        applyReferenceVideos(api, COND, [videoRow({ trim: 34 })], scaling('max'));

        // 34 goes down to one 17m+5 clip: AddGuide and the reference node each
        // crop a longer batch to the grid themselves, so cutting to the rung
        // above would only encode frames the model throws away. The soundtrack
        // follows the same cut so the row never carries audio for frames it
        // dropped.
        const [trim] = idsOf(api, 'ImageFromBatch');
        expect(api[trim].inputs.length).toBe(22);
        expect(api[trim].inputs.batch_index).toBe(0);

        const [audio] = idsOf(api, 'TrimAudioDuration');
        expect(api[audio].inputs.duration).toBeCloseTo(22 / 24);
        expect(api[audio].inputs.start_index).toBe(0);
    });

    it('takes the clip tail when the row reads from the end', () => {
        const api = makeApi();
        applyReferenceVideos(
            api,
            COND,
            [videoRow({ trim: 34, last: true })],
            scaling('max'),
        );
        const [trim] = idsOf(api, 'ImageFromBatch');
        expect(api[trim].inputs.batch_index).toBe(-22);
        const [audio] = idsOf(api, 'TrimAudioDuration');
        expect(api[audio].inputs.start_index).toBeCloseTo(-22 / 24);
    });

    it('cuts a latent anchor up to the rung its region needs', () => {
        // The opposite direction, and it has to stay the opposite: the region
        // this row freezes is sized from the same number, so a clip cut short of
        // it would be padded with repeated frames and frozen that way.
        const api = makeApi();
        applyReferenceVideos(
            api,
            COND,
            [videoRow({ trim: 34, latent: true })],
            scaling('max'),
        );
        const [trim] = idsOf(api, 'ImageFromBatch');
        expect(api[trim].inputs.length).toBe(39);

        const [audio] = idsOf(api, 'TrimAudioDuration');
        expect(api[audio].inputs.duration).toBeCloseTo(39 / 24);
    });

    it('leaves the clip whole when trim is off', () => {
        const api = makeApi();
        applyReferenceVideos(api, COND, [videoRow({ trim: 0 })], scaling('max'));

        expect(idsOf(api, 'ImageFromBatch').length).toBe(0);
        expect(idsOf(api, 'TrimAudioDuration').length).toBe(0);
        // Frames come off the frame-rate switch, which is what keeps a clip
        // that is not at 24 fps aligned with the tab.
        const wired = nodeAt(api, api[COND].inputs['ref_videos.ref_video_0']);
        expect(wired.class_type).toBe('ComfySwitchNode');
        expect(wired.inputs.on_false).toEqual([idsOf(api, 'GetVideoComponents')[0], 0]);
        expect(idsOf(api, 'RIFE_FPS_Resample').length).toBe(1);
        expect(api[idsOf(api, 'RIFE_FPS_Resample')[0]].inputs.fps_out).toBe(24);
    });

    it('drops the soundtrack of a silent row', () => {
        const api = makeApi();
        applyReferenceVideos(
            api,
            COND,
            [videoRow({ no_audio: true })],
            scaling('max'),
        );
        expect(
            api[COND].inputs['ref_video_audios.ref_video_audio_0'],
        ).toBeUndefined();
        expect(idsOf(api, 'TrimAudioDuration').length).toBe(0);
    });

    it('scales a video row that only serves as a reference', () => {
        const api = makeApi();
        applyReferenceVideos(api, COND, [videoRow()], scaling('scale'));

        const [scaleId] = idsOf(api, 'ImageScaleToTotalPixels');
        expect(scaleId).toBeTruthy();
        const wired = nodeAt(api, api[COND].inputs['ref_videos.ref_video_0']);
        expect(wired.class_type).toBe('ComfySwitchNode');
        // The scale chain hangs off the trimmed frames, not off the raw clip.
        expect(wired.inputs.on_false).toEqual([idsOf(api, 'ImageFromBatch')[0], 0]);
        expect(wired.inputs.on_true).toEqual([scaleId, 0]);
    });

    it('carries a latent anchor at its natural size, and the anchor reads that back', () => {
        const api = makeApi();
        applyReferenceVideos(
            api,
            COND,
            [videoRow({ latent: true })],
            scaling('scale'),
        );
        expect(idsOf(api, 'ImageScaleToTotalPixels').length).toBe(0);

        // The anchor machinery digs the source out of the conditioning node, so
        // what is wired there is exactly what gets frozen: the trimmed frames,
        // at the size they were uploaded, before the anchor scales them once to
        // the video canvas.
        const source = anchorSourceRef(api, COND, {
            kind: 'video',
            index: 0,
            position: 0,
            trim: 34,
            latent: true,
        });
        expect(source).toBeDefined();
        const [nodeId] = source as NodeRef;
        expect(api[nodeId].class_type).toBe('ImageFromBatch');
        expect(api[nodeId].inputs.length).toBe(39);
    });
});

describe('applyReferenceAudios', () => {
    it('wires each audio row into its own slot', () => {
        const api = makeApi();
        applyReferenceAudios(api, COND, [
            { audio: 'a.mp3' },
            { audio: 'b.mp3', skip: true },
        ]);
        expect(Object.keys(api[COND].inputs)).toEqual([
            'ref_audios.ref_audio_0',
        ]);
        expect(idsOf(api, 'LoadAudio').length).toBe(1);
    });

    it('cuts a trimmed row to the seconds it asked for', () => {
        const api = makeApi();
        applyReferenceAudios(api, COND, [{ audio: 'a.mp3', trim: 12.5 }]);

        const [trim] = idsOf(api, 'TrimAudioDuration');
        expect(api[trim].inputs.duration).toBe(12.5);
        expect(api[trim].inputs.start_index).toBe(0);
        // The anchor digs this same cut-out back out of the conditioning node,
        // so what is wired is exactly the stretch that gets frozen.
        expect(api[COND].inputs['ref_audios.ref_audio_0']).toEqual([trim, 0]);
    });

    it('takes the tail of the file when the row reads from the end', () => {
        const api = makeApi();
        applyReferenceAudios(api, COND, [
            { audio: 'a.mp3', trim: 5, last: true },
        ]);
        const [trim] = idsOf(api, 'TrimAudioDuration');
        expect(api[trim].inputs.start_index).toBe(-5);
        expect(api[trim].inputs.duration).toBe(5);
    });

    it('leaves the file whole when trim is off', () => {
        const api = makeApi();
        applyReferenceAudios(api, COND, [{ audio: 'a.mp3', trim: 0 }]);
        expect(idsOf(api, 'TrimAudioDuration').length).toBe(0);
        expect(api[COND].inputs['ref_audios.ref_audio_0']).toEqual([
            idsOf(api, 'LoadAudio')[0],
            0,
        ]);
    });
});
