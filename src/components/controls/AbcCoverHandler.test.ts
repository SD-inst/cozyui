import { describe, expect, it } from 'vitest';
import { Workflow, isNodeRef } from '../../api/graph';
import { controlType } from '../../redux/config';
import { applyAbcCover } from './AbcCoverHandler';

const control: controlType = {
    id: 'handle',
    field: 'value',
    consumer_node_id: '7',
    consumer_field: 'abc',
    encoder_name: 'sheetsage2_bf16.safetensors',
    abc_mode: 'full',
};

/** Mirrors the tab's workflow: the music node asks for a score it does not have. */
const makeApi = (): Workflow => ({
    '1': {
        inputs: { ckpt_name: 'acemusic/ace_music_v1_flash_int8_convrot.safetensors' },
        class_type: 'CheckpointLoaderSimple',
    },
    '7': {
        inputs: {
            caption: 'warm synth pop',
            abc: '',
            use_abc: false,
            clip: ['1', 1],
        },
        class_type: 'TextEncodeAceMusicFlash',
    },
    '10': { inputs: { positive: ['7', 0] }, class_type: 'KSampler' },
});

/** Every input pointing at a node id the graph does not define. */
const dangling = (api: Workflow): string[] =>
    Object.entries(api)
        .flatMap(([id, node]) =>
            Object.entries(node.inputs)
                .filter(([, v]) => isNodeRef(v) && !api[(v as [string, number])[0]])
                .map(([field]) => `${id}.${field}`),
        )
        .sort();

describe('applyAbcCover', () => {
    it('leaves the run without a score when no recording was chosen', () => {
        const api = makeApi();
        applyAbcCover(api, '', control);

        expect(api['7'].inputs.abc).toBe('');
        expect(Object.keys(api)).toEqual(['1', '7', '10']);
    });

    it('transcribes the recording and hands the score to the music node', () => {
        const api = makeApi();
        applyAbcCover(api, 'input/song.mp3', control);

        const abc = api['7'].inputs.abc;
        expect(isNodeRef(abc)).toBe(true);
        const [abcId] = abc as [string, number];
        expect(api[abcId].class_type).toBe('SheetSage2AudioToABC');
        expect(api[abcId].inputs.mode).toBe('full');

        const [audioId] = api[abcId].inputs.audio as [string, number];
        expect(api[audioId].class_type).toBe('LoadAudio');
        expect(api[audioId].inputs.audio).toBe('input/song.mp3');

        const [encoderId] = api[abcId].inputs.audio_encoder as [string, number];
        expect(api[encoderId].class_type).toBe('AudioEncoderLoader');
        expect(api[encoderId].inputs.audio_encoder_name).toBe(
            'sheetsage2_bf16.safetensors',
        );
    });

    it('keeps the graph sendable and out of the way of the existing ids', () => {
        const api = makeApi();
        applyAbcCover(api, 'input/song.mp3', control);

        expect(dangling(api)).toEqual([]);
        expect(Object.keys(api).filter((id) => !makeApi()[id])).toHaveLength(3);
    });

    it('does nothing rather than wire a half-named chain', () => {
        const api = makeApi();
        applyAbcCover(api, 'input/song.mp3', {
            ...control,
            encoder_name: undefined,
        });

        expect(api['7'].inputs.abc).toBe('');
        expect(Object.keys(api)).toEqual(['1', '7', '10']);
    });
});
