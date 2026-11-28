import { readdirSync, readFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';
import en from './locales/en';
import ru from './locales/ru';

// HelpButton resolves a tooltip as `help.<tooltip>`, so a tooltip is a key into
// the help namespace and never an already translated string: handing it tr(...)
// makes the lookup miss and polyglot answers with the key itself, which the
// user then reads as "help." glued onto the sentence. Both halves of that
// convention are checked here — every key asked for exists in both locales, and
// nothing passes text where a key belongs.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const sourceFiles = (dir: string, found: string[] = []): string[] => {
    for (const entry of readdirSync(resolve(ROOT, dir), {
        withFileTypes: true,
    })) {
        const rel = `${dir}/${entry.name}`;
        if (entry.isDirectory()) {
            sourceFiles(rel, found);
        } else if (
            entry.name.endsWith('.tsx') &&
            !entry.name.includes('.test.')
        ) {
            found.push(rel);
        }
    }
    return found;
};

const sources = sourceFiles('components').map((rel) => ({
    rel,
    text: readFileSync(resolve(ROOT, rel), 'utf8'),
}));

const tooltipKeys = (text: string): string[] =>
    [...text.matchAll(/tooltip=['"]([a-z0-9_]+)['"]/g)].map((m) => m[1]);

const helpOf = (locale: unknown): Record<string, string> =>
    ((locale as { help?: Record<string, string> }).help ?? {});

describe('tooltip help keys', () => {
    it('has at least one tooltip to check', () => {
        const total = sources.reduce(
            (sum, { text }) => sum + tooltipKeys(text).length,
            0,
        );
        expect(total).toBeGreaterThan(0);
    });

    it('every tooltip key has a help entry in en and in ru', () => {
        const problems: string[] = [];
        for (const { rel, text } of sources) {
            for (const key of tooltipKeys(text)) {
                if (!helpOf(en)[key]) {
                    problems.push(`${rel}: help.${key} missing in en.ts`);
                }
                if (!helpOf(ru)[key]) {
                    problems.push(`${rel}: help.${key} missing in ru.ts`);
                }
            }
        }
        expect(problems).toEqual([]);
    });

    it('never hands HelpButton a translated string instead of a key', () => {
        const offenders = sources
            .filter(({ text }) => /tooltip=\{tr\(/.test(text))
            .map(({ rel }) => rel);
        expect(offenders).toEqual([]);
    });
});
