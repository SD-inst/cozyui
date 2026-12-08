import { describe, expect, it } from 'vitest';
import { buildTagIndex } from './tagIndex';

describe('buildTagIndex', () => {
    it('indexes every word of the name', () => {
        expect(buildTagIndex('single_static_shot', [])).toEqual([
            'single',
            'static',
            'shot',
        ]);
    });

    it('treats a space as a word separator too', () => {
        expect(buildTagIndex('single static shot', [])).toEqual([
            'single',
            'static',
            'shot',
        ]);
    });

    it('indexes the aliases next to the name', () => {
        expect(buildTagIndex('single_static_shot', ['sss', 'static shot'])).toEqual([
            'single',
            'static',
            'shot',
            'sss',
        ]);
    });

    it('lower-cases, because the completion always asks in lower case', () => {
        expect(buildTagIndex('SSS', [])).toEqual(['sss']);
    });

    it('indexes a slash shortcut with and without the slash', () => {
        // `/fsn` is how the danbooru list spells some of its shortcuts; the
        // completion strips the slash from what was typed, so both work.
        expect(buildTagIndex('fate/stay_night', ['/fsn'])).toEqual([
            'fate/stay',
            'night',
            '/fsn',
            'fsn',
        ]);
    });

    it('keeps the raw words when nothing survives the cleanup', () => {
        expect(buildTagIndex('!!!', [])).toEqual(['!!!']);
    });
});
