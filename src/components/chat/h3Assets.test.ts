import { describe, expect, it } from 'vitest';
import {
    buildH3AssetMapping,
    h3ModsMediaField,
    type h3AssetFieldsType,
} from './h3Assets';
import {
    resolveAttachments,
    type mediaFieldType,
} from './chatAssets';

// The R2V wiring: the same field list the tab hands to `ChatComponent`.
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

const everythingSees = {
    supportsVideo: true,
    supportsAudio: true,
};

const mapping = (
    values: Record<string, unknown>,
    modKinds: Record<string, string> = {},
    options = {},
): string => {
    const attachments = resolveAttachments(fields, values, {
        ...everythingSees,
        ...options,
    });
    return buildH3AssetMapping(assets, values, attachments, modKinds);
};

describe('buildH3AssetMapping (R2V)', () => {
    it('declares a mod as a subject and never as a picture', () => {
        // A mod conditions the run through latents alone: it owns no asset
        // label, so the chat is not shown its cover and no picture number
        // shifts because of it.
        const values = {
            refmods: [{ id: 'mod-1' }],
            ref_images: [{ image: 'woman.png' }],
        };
        expect(mapping(values, { 'mod-1': 'video' })).toBe(
            [
                '// mapping:',
                '// <Subject 1> = not in this message',
                '// <Picture 1> = in image 1',
            ].join('\n'),
        );
    });

    it('says where a label is, never what the file is called', () => {
        // A caption lists its sources as "the woman in <Picture 1>, <Picture
        // 2>". A right-hand side that reads as an asset noun lands in that
        // slot and leaks into the prompt, so every one of them is a predicate.
        const values = {
            refmods: [{ id: 'mod-1' }],
            ref_images: [{ image: 'a.png' }, { image: 'b.png', latent: true }],
            ref_videos: [{ video: 'v.mp4' }],
            ref_audio: [{ audio: 'voice.mp3' }],
        };
        for (const line of mapping(values, { 'mod-1': 'video' }).split('\n')) {
            if (line === '// mapping:') continue;
            expect(line).toMatch(
                /^\/\/ <[A-Za-z]+ \d+> = (in |not in this message)/,
            );
        }
    });

    it('numbers each kind on its own, in the order the run presents them', () => {
        const values = {
            refmods: [{ id: 'mod-1' }, { id: 'mod-2' }],
            ref_images: [{ image: 'a.png' }, { image: 'b.png' }],
            ref_videos: [{ video: 'v.mp4' }],
            ref_audio: [{ audio: 'voice.mp3' }],
        };
        expect(mapping(values, { 'mod-1': 'video', 'mod-2': 'image' })).toBe(
            [
                '// mapping:',
                '// <Subject 1> = not in this message',
                '// <Subject 2> = not in this message',
                '// <Picture 1> = in image 1',
                '// <Picture 2> = in image 2',
                '// <Audio 1> = in the soundtrack of <Video 1>',
                '// <Video 1> = in video 1',
                '// <Audio 2> = in audio 1',
            ].join('\n'),
        );
    });

    it('gives the soundtrack of a video its audio number', () => {
        // A standalone file is the second audio the run presents, whatever the
        // user calls it in the description.
        const values = {
            ref_videos: [{ video: 'v.mp4' }, { video: 'w.mp4', no_audio: true }],
            ref_audio: [{ audio: 'voice.mp3' }],
        };
        expect(mapping(values)).toBe(
            [
                '// mapping:',
                '// <Audio 1> = in the soundtrack of <Video 1>',
                '// <Video 1> = in video 1',
                '// <Video 2> = in video 2',
                '// <Audio 2> = in audio 1',
            ].join('\n'),
        );
    });

    it('says so when a row that conditions the run is not in the message', () => {
        const values = {
            // Hidden from the chat by its own toggle, and still wired for the
            // run: the caption still has to be able to name it.
            ref_images: [{ image: 'a.png' }, { image: 'b.png', skip_chat: true }],
        };
        expect(mapping(values)).toBe(
            [
                '// mapping:',
                '// <Picture 1> = in image 1',
                '// <Picture 2> = not in this message',
            ].join('\n'),
        );
    });

    it('leaves a row that only anchors out of the numbering', () => {
        // A keyframe row is handed to the sampler and unwired from the
        // conditioning, so nothing in the caption may cite it.
        const values = {
            ref_images: [
                { image: 'anchor.png', keyframe: true },
                { image: 'anchor2.png', latent: true },
                { image: 'both.png', keyframe: true, reference: true },
                { image: 'plain.png' },
            ],
        };
        expect(mapping(values)).toBe(
            [
                '// mapping:',
                '// <Picture 1> = in image 3',
                '// <Picture 2> = in image 4',
            ].join('\n'),
        );
    });

    // A row skipped for the run is still attached — `skip` is the generation's
    // toggle — so it is in the message, and simply owns no label. A mod is
    // never attached at all.
    it('drops a row the user skipped, and an audio mod', () => {
        const values = {
            refmods: [{ id: 'mod-1' }, { id: 'voice' }, { id: 'mod-2', skip: true }],
            ref_images: [{ image: 'a.png', skip: true }],
        };
        expect(mapping(values, { 'mod-1': 'image', voice: 'audio' })).toBe(
            [
                '// mapping:',
                '// <Subject 1> = not in this message',
            ].join('\n'),
        );
    });

    it('names an attached file by its place in the message when the provider cannot take it', () => {
        const values = {
            ref_videos: [{ video: 'v.mp4' }],
            ref_audio: [{ audio: 'voice.mp3' }],
        };
        expect(
            mapping(values, {}, { supportsVideo: false, supportsAudio: false }),
        ).toBe(
            [
                '// mapping:',
                '// <Audio 1> = in the soundtrack of <Video 1>',
                '// <Video 1> = not in this message',
                '// <Audio 2> = not in this message (audio file 1)',
            ].join('\n'),
        );
    });

    it('writes nothing when the task has no assets', () => {
        expect(mapping({})).toBe('');
    });
});

describe('buildH3AssetMapping (I2V)', () => {
    const i2vFields: mediaFieldType[] = [
        { name: 'first_frame', kind: 'image' },
        { name: 'last_frame', kind: 'image' },
        h3ModsMediaField,
    ];
    const i2vAssets: h3AssetFieldsType = {
        firstFrame: 'first_frame',
        lastFrame: 'last_frame',
        mods: 'refmods',
    };
    const i2v = (values: Record<string, unknown>): string =>
        buildH3AssetMapping(
            i2vAssets,
            values,
            resolveAttachments(i2vFields, values, everythingSees),
            {},
        );

    it('numbers the keyframes first and says which end each is', () => {
        expect(
            i2v({
                first_frame: 'open.png',
                last_frame: 'close.png',
                refmods: [{ id: 'mod-1' }],
            }),
        ).toBe(
            [
                '// mapping:',
                '// <Subject 1> = not in this message',
                '// <Picture 1> = in image 1 (the first frame of the video)',
                '// <Picture 2> = in image 2 (the last frame of the video)',
            ].join('\n'),
        );
    });

    it('numbers a lone last frame as the first picture', () => {
        expect(i2v({ last_frame: 'close.png' })).toBe(
            [
                '// mapping:',
                '// <Picture 1> = in image 1 (the last frame of the video)',
            ].join('\n'),
        );
    });
});

describe('resolveAttachments', () => {
    it('keeps the row index of an array field and numbers each kind apart', () => {
        const attachments = resolveAttachments(
            fields,
            {
                refmods: [{ id: '' }, { id: 'mod-1' }],
                ref_images: [{ image: 'a.png' }, {}, { image: 'b.png' }],
                ref_videos: [{ video: 'v.mp4' }],
                ref_audio: [{ audio: 'voice.mp3' }],
            },
            everythingSees,
        );
        expect(
            attachments.map((a) => [a.field, a.row, a.kind, a.position]),
        ).toEqual([
            ['ref_images', 0, 'image', 1],
            ['ref_images', 2, 'image', 2],
            ['ref_videos', 0, 'video', 1],
            ['ref_audio', 0, 'audio', 1],
        ]);
    });

    it('never shows the model a file the field cannot carry', () => {
        const attachments = resolveAttachments(
            fields,
            {
                ref_images: [
                    { image: 'clip.mp4' },
                    { image: 'song.mp3' },
                    { image: 'ok.png' },
                ],
            },
            everythingSees,
        );
        expect(attachments.map((a) => a.filename)).toEqual(['ok.png']);
    });

    it('never attaches a reference mod, of any kind', () => {
        // An asset the caption may never name has no business being shown: the
        // model accounts for what it is given, badly or by inventing a number.
        const attachments = resolveAttachments(
            fields,
            { refmods: [{ id: 'voice' }, { id: 'face' }] },
            everythingSees,
        );
        expect(attachments).toEqual([]);
    });
});
