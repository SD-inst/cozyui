import { describe, expect, it } from 'vitest';
import { controlType } from '../../redux/config';
import {
    applyReferenceWiring,
    keepsReference,
} from './MiniMaxH3ReferenceWiring';

const control: controlType = {
    id: 'handle',
    field: '',
    cond_node_id: '105:104',
};

const apiWith = (): Record<string, any> => ({
    '105:104': {
        class_type: 'MiniMaxH3ReferenceToVideo',
        inputs: {
            prompt: 'p',
            'ref_images.ref_image_0': ['200', 0],
            'ref_images.ref_image_1': ['201', 0],
            'ref_videos.ref_video_0': ['300', 0],
            'ref_videos.ref_video_1': ['301', 0],
            'ref_videos.ref_video_2': ['302', 0],
            'ref_video_audios.ref_video_audio_0': ['300', 1],
            'ref_video_audios.ref_video_audio_1': ['301', 1],
        },
    },
    // The producer chains stay: the anchor fit chain reads them.
    '300': { class_type: 'LoadVideo', inputs: { file: 'a.mp4' } },
});

const wired = (api: Record<string, any>) =>
    Object.keys(api['105:104'].inputs)
        .filter((key) => key.startsWith('ref_'))
        .sort();

describe('keepsReference', () => {
    it('keeps the reference of a plain row', () => {
        expect(keepsReference({ image: 'a.png' })).toBe(true);
        // A stored false with no anchor is the same as auto: the row is only
        // ever a reference, so there is nothing to opt out of.
        expect(keepsReference({ image: 'a.png', reference: false })).toBe(true);
    });

    it('drops the reference once the row anchors', () => {
        expect(keepsReference({ video: 'v.mp4', latent: true })).toBe(false);
        expect(keepsReference({ video: 'v.mp4', keyframe: true })).toBe(false);
        expect(
            keepsReference({ video: 'v.mp4', keyframe: true, latent: true }),
        ).toBe(false);
    });

    it('honours the explicit override', () => {
        expect(
            keepsReference({ video: 'v.mp4', latent: true, reference: true }),
        ).toBe(true);
    });
});

describe('applyReferenceWiring', () => {
    it('unwires the anchored rows and leaves the rest alone', () => {
        const api = apiWith();
        applyReferenceWiring(
            api,
            control,
            [{ image: 'a.png' }, { image: 'b.png', latent: true }],
            [
                { video: 'v0.mp4', keyframe: true, latent: true },
                { video: 'v1.mp4', latent: true, reference: true },
                { video: 'v2.mp4' },
            ],
        );
        expect(wired(api)).toEqual([
            'ref_images.ref_image_0',
            'ref_video_audios.ref_video_audio_1',
            'ref_videos.ref_video_1',
            'ref_videos.ref_video_2',
        ]);
    });

    it('drops the soundtrack wiring with its video', () => {
        const api = apiWith();
        applyReferenceWiring(api, control, [], [
            { video: 'v0.mp4', latent: true },
        ]);
        expect(wired(api)).not.toContain('ref_video_audios.ref_video_audio_0');
        expect(wired(api)).not.toContain('ref_videos.ref_video_0');
    });

    it('leaves a row that is neither keyframe nor anchor wired', () => {
        // Losing the asset silently is worse than the wasted compute: skip is
        // the way to stop using a row.
        const api = apiWith();
        applyReferenceWiring(api, control, [], [
            { video: 'v0.mp4', reference: false },
        ]);
        expect(wired(api)).toContain('ref_videos.ref_video_0');
    });

    it('is a no-op for rows that were never wired', () => {
        // Skipped rows never get an input from the Reference* handlers, so an
        // anchored one among them simply has nothing to remove.
        const api = apiWith();
        delete api['105:104'].inputs['ref_videos.ref_video_2'];
        const before = wired(api);
        applyReferenceWiring(api, control, [], [
            { video: 'v0.mp4' },
            { video: 'v1.mp4' },
            { video: '', skip: true, latent: true },
        ]);
        expect(wired(api)).toEqual(before);
    });

    it('does nothing without the conditioning node id', () => {
        const api = apiWith();
        const before = wired(api);
        applyReferenceWiring(
            api,
            { id: 'handle', field: '' },
            [{ image: 'b.png', latent: true }],
            [],
        );
        expect(wired(api)).toEqual(before);
    });
});

describe('applyReferenceWiring — standalone audio rows', () => {
    const apiWithAudio = (): Record<string, any> => ({
        '105:104': {
            class_type: 'MiniMaxH3ReferenceToVideo',
            inputs: {
                prompt: 'p',
                'ref_audios.ref_audio_0': ['400', 0],
                'ref_audios.ref_audio_1': ['401', 0],
                'ref_audios.ref_audio_2': ['402', 0],
            },
        },
        // The LoadAudio chain stays: the anchor splice reads it back.
        '400': { class_type: 'LoadAudio', inputs: { audio: 'a.mp3' } },
    });

    it('drops the file that only anchors, keeps the one that is asked for', () => {
        const api = apiWithAudio();
        applyReferenceWiring(api, control, [], [], [
            { audio: 'a.mp3', latent: true },
            { audio: 'b.mp3', latent: true, reference: true },
            { audio: 'c.mp3' },
        ]);
        expect(wired(api)).toEqual([
            'ref_audios.ref_audio_1',
            'ref_audios.ref_audio_2',
        ]);
    });

    it('drops the file of a keyframe-only row too', () => {
        // The guide already hands the soundtrack to the model, and the chat
        // drops the row by the same rule, so the two halves cannot disagree.
        const api = apiWithAudio();
        applyReferenceWiring(api, control, [], [], [
            { audio: 'a.mp3', keyframe: true },
            { audio: 'b.mp3' },
        ]);
        // Row 2 has no form row at all, so nothing is claimed over it.
        expect(wired(api)).toEqual([
            'ref_audios.ref_audio_1',
            'ref_audios.ref_audio_2',
        ]);
    });

    it('is a no-op for audio rows that were never wired', () => {
        const api = apiWithAudio();
        delete api['105:104'].inputs['ref_audios.ref_audio_2'];
        const before = wired(api);
        applyReferenceWiring(api, control, [], [], [
            { audio: 'a.mp3' },
            { audio: 'b.mp3' },
            { audio: '', skip: true, latent: true },
        ]);
        expect(wired(api)).toEqual(before);
    });
});
