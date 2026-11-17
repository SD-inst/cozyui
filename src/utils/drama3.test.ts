import { describe, expect, it } from 'vitest';
import {
    DRAMA3_MAX_VOICES,
    drama3Cast,
    formatDrama3SpeakersLine,
} from './drama3';

describe('drama3Cast', () => {
    it('keeps the array position as the speaker number', () => {
        // The empty slot in the middle is not cast, but it still holds its
        // position: the badge, the node slot and the tag have to agree.
        expect(
            drama3Cast([
                { audio: 'a.wav', character: 'Anna' },
                { audio: '', character: '' },
                { audio: 'b.wav', character: 'Bob' },
            ]),
        ).toEqual([
            { index: 0, name: 'Anna', audio: 'a.wav' },
            { index: 2, name: 'Bob', audio: 'b.wav' },
        ]);
    });

    it('drops skipped entries', () => {
        expect(
            drama3Cast([
                { audio: 'a.wav', character: 'Anna', skip: true },
                { audio: 'b.wav', character: 'Bob' },
            ]),
        ).toEqual([{ index: 1, name: 'Bob', audio: 'b.wav' }]);
    });

    it('keeps a named slot with no clip: the model voices that speaker', () => {
        expect(drama3Cast([{ audio: '', character: 'Bob' }])).toEqual([
            { index: 0, name: 'Bob', audio: '' },
        ]);
    });

    it('trims the name and cuts the cast at the node voice slots', () => {
        const speakers = Array.from({ length: DRAMA3_MAX_VOICES + 3 }, () => ({
            audio: 'a.wav',
            character: '  Ann  ',
        }));
        const cast = drama3Cast(speakers);
        expect(cast).toHaveLength(DRAMA3_MAX_VOICES);
        expect(cast[0].name).toBe('Ann');
        expect(cast[cast.length - 1].index).toBe(DRAMA3_MAX_VOICES - 1);
    });

    it('reads a non-array as no speakers', () => {
        expect(drama3Cast(undefined)).toEqual([]);
        expect(drama3Cast('file.wav')).toEqual([]);
    });
});

describe('formatDrama3SpeakersLine', () => {
    it('maps every name to the tag that performs it', () => {
        expect(
            formatDrama3SpeakersLine([
                { index: 0, name: 'Anna', audio: 'a.wav' },
                { index: 2, name: 'Bob', audio: '' },
            ]),
        ).toBe('Anna = <|speaker:0|>, Bob = <|speaker:2|>');
    });

    it('names an unnamed speaker by its position', () => {
        expect(
            formatDrama3SpeakersLine([{ index: 1, name: '', audio: 'b.wav' }]),
        ).toBe('Speaker 2 = <|speaker:1|>');
    });

    it('is empty when nobody is cast', () => {
        expect(formatDrama3SpeakersLine([])).toBe('');
    });
});
