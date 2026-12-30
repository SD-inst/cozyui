import { describe, expect, it } from 'vitest';
import { resolveAttachments, type mediaFieldType } from './chatAssets';
import {
    buildH3AssetMapping,
    h3ModsMediaField,
    type h3AssetFieldsType,
} from './h3Assets';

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

/** The mapping an R2V task writes, with the attachments it is written against. */
const mapping = (
    values: Record<string, unknown>,
    options: { supportsVideo?: boolean; supportsAudio?: boolean } = {},
): string =>
    buildH3AssetMapping(
        assets,
        values,
        resolveAttachments(fields, values, {
            supportsVideo: true,
            supportsAudio: false,
            ...options,
        }),
    );

const task = (over: Record<string, unknown> = {}) => ({
    ref_images: [{ image: 'a.png' }, { image: 'b.png' }],
    ref_videos: [{ video: 'v.mp4' }],
    ref_audio: [{ audio: 'voice.mp3' }],
    refmods: [{ id: 'mod-1' }],
    ...over,
});

describe('buildH3AssetMapping', () => {
    it('says nothing when counting attachments is enough', () => {
        expect(
            mapping(
                task({
                    ref_videos: [{ video: 'v.mp4', no_audio: true }],
                    ref_audio: [],
                }),
            ),
        ).toBe('');
    });

    it('names the sound a video carries', () => {
        expect(
            mapping(
                task({
                    ref_audio: [],
                }),
            ),
        ).toBe(
            [
                '// mapping:',
                '// <Audio 1> = in the soundtrack of <Video 1>',
            ].join('\n'),
        );
    });

    it('numbers a standalone audio past the soundtracks', () => {
        expect(mapping(task(), { supportsAudio: true })).toBe(
            [
                '// mapping:',
                '// <Audio 1> = in the soundtrack of <Video 1>',
                '// <Audio 2> = in audio 1',
            ].join('\n'),
        );
    });

    it('points a file the message does not carry at the description', () => {
        expect(
            mapping(
                task({ ref_videos: [{ video: 'v.mp4', no_audio: true }] }),
            ),
        ).toBe(
            [
                '// mapping:',
                '// <Audio 1> = audio file 1 of the description',
            ].join('\n'),
        );
    });

    it('moves every label behind a reference the message hides', () => {
        expect(
            mapping(
                task({
                    ref_images: [
                        { image: 'a.png', skip_chat: true },
                        { image: 'b.png' },
                    ],
                    ref_videos: [{ video: 'v.mp4', no_audio: true }],
                    ref_audio: [],
                }),
            ),
        ).toBe(
            [
                '// mapping:',
                '// <Picture 1> = from the description alone',
                '// <Picture 2> = in image 1',
            ].join('\n'),
        );
    });

    it('keeps a row that only anchors out of the counting', () => {
        const values = task({
            ref_images: [{ image: 'a.png', keyframe: true }, { image: 'b.png' }],
            ref_videos: [{ video: 'v.mp4', no_audio: true }],
            ref_audio: [],
        });
        // The anchor reaches the sampler and never the encoder, so it is neither
        // attached nor numbered, and `<Picture 1>` stays the first image.
        const images = resolveAttachments(fields, values, {
            supportsVideo: true,
        }).filter((a) => a.kind === 'image');
        expect(images.map((a) => [a.filename, a.position])).toEqual([
            ['b.png', 1],
        ]);
        expect(mapping(values)).toBe('');
    });

    it('attaches only what a caption can name', () => {
        const attachments = resolveAttachments(
            fields,
            task({
                ref_images: [
                    { image: 'gone.png', skip: true },
                    { image: 'anchor.png', latent: true },
                    { image: 'kept.png' },
                ],
                ref_videos: [],
                ref_audio: [],
            }),
            { supportsVideo: true },
        );
        expect(attachments.map((a) => a.filename)).toEqual(['kept.png']);
    });

    it('numbers an anchored audio row out of the run', () => {
        const values = task({
            ref_videos: [{ video: 'v.mp4', no_audio: true }],
            ref_audio: [
                { audio: 'bed.mp3', latent: true },
                { audio: 'voice.mp3' },
            ],
        });
        // The file frozen into the latent never enters the presentation, so it
        // owns no label and shifts no number: the file after it is still the
        // first audio of the description.
        expect(
            resolveAttachments(fields, values, { supportsAudio: true })
                .filter((a) => a.kind === 'audio')
                .map((a) => a.filename),
        ).toEqual(['voice.mp3']);
        expect(mapping(values)).toBe(
            [
                '// mapping:',
                '// <Audio 1> = audio file 1 of the description',
            ].join('\n'),
        );
    });

    it('declares no subject for a mod', () => {
        expect(
            mapping({ refmods: [{ id: 'mod-1' }, { id: 'mod-2' }] }),
        ).toBe('');
    });

    it('states what a keyframe is, wherever it sits', () => {
        const i2vFields: mediaFieldType[] = [
            { name: 'first_frame', kind: 'image' },
            { name: 'last_frame', kind: 'image' },
            h3ModsMediaField,
        ];
        const i2vAssets: h3AssetFieldsType = {
            mods: 'refmods',
            firstFrame: 'first_frame',
            lastFrame: 'last_frame',
        };
        const values = {
            first_frame: 'open.png',
            last_frame: 'close.png',
            refmods: [{ id: 'mod-1' }],
        };
        expect(
            buildH3AssetMapping(
                i2vAssets,
                values,
                resolveAttachments(i2vFields, values, { supportsVideo: true }),
            ),
        ).toBe(
            [
                '// mapping:',
                '// <Picture 1> = the first frame of the video',
                '// <Picture 2> = the last frame of the video',
            ].join('\n'),
        );
    });

    it('never states that a file is missing from the message', () => {
        // The caption cites what a label is, never how our plumbing delivered
        // it: an absence stated in the mapping comes back as "(not in this
        // message)" inside a subject definition.
        const rich = task({
            ref_images: [
                { image: 'a.png', skip_chat: true },
                { image: 'b.png', keyframe: true },
                { image: 'c.png' },
            ],
        });
        for (const values of [task(), rich]) {
            for (const supportsAudio of [false, true]) {
                const text = mapping(values, { supportsAudio });
                expect(text).not.toMatch(/not in this message|not shown|unseen/);
            }
        }
    });
});
