import { describe, expect, it } from 'vitest';
import { parseStoredJson } from './jsonField';

describe('parseStoredJson', () => {
    it('reads back what was written', () => {
        expect(parseStoredJson<{ tab: string }>('{"tab":"Wan"}')).toEqual({
            tab: 'Wan',
        });
    });

    it.each([
        ['a field the row never had', undefined],
        ['a field left empty', ''],
        ['a field holding a bare null', null],
    ])('answers null for %s', (_what, raw) => {
        expect(parseStoredJson(raw)).toBeNull();
    });

    it.each(['{"tab":', 'Wan', '{"tab":Wan}'])(
        'answers null rather than throwing on %j',
        (raw) => {
            expect(() => parseStoredJson(raw)).not.toThrow();
            expect(parseStoredJson(raw)).toBeNull();
        },
    );

    it('hands over whatever the text did hold, shape and all', () => {
        // Deciding what an unexpected shape means is the caller's business;
        // the reader only promises not to throw about it.
        expect(parseStoredJson('"a string"')).toBe('a string');
        expect(parseStoredJson('null')).toBeNull();
        expect(parseStoredJson('[]')).toEqual([]);
    });
});
