import { readdirSync, readFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';
import { statusEnum } from '../redux/progress';
import en from './locales/en';
import ru from './locales/ru';

// Every translation the codebase asks for must resolve in both locales. Polyglot
// answers a missing key with the key itself, so a typo or a rename that drops a
// locale entry ships a raw `some.key.path` label to the user instead of
// crashing — `yarn build` (tsc + vitest) is the gate that catches it here.
//
// Three layers:
//   1. every literal `tr('key')` / `translate('key')` / `crashTranslate('key')`
//      call in the sources (ternary branches included) exists in en AND in ru;
//   2. the two locale files define exactly the same key sets — a key added to
//      en but not to ru is "not translated" even though nothing errors;
//   3. every dynamic `` tr(`prefix.${value}`) `` call site is registered in
//      `dynamicDomains` below with the concrete keys it can produce, and those
//      keys exist. A new dynamic call site fails the test until it is
//      registered, so the ledger cannot rot silently.

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const sourceFiles = (dir: string, found: string[] = []): string[] => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = resolve(dir, entry.name);
        if (entry.isDirectory()) {
            sourceFiles(full, found);
        } else if (
            /\.(ts|tsx)$/.test(entry.name) &&
            !entry.name.includes('.test.') &&
            !full.endsWith('i18n/locales/en.ts') &&
            !full.endsWith('i18n/locales/ru.ts')
        ) {
            found.push(full);
        }
    }
    return found;
};

const sources = sourceFiles(SRC).map((full) => ({
    rel: full.slice(SRC.length + 1),
    text: readFileSync(full, 'utf8'),
}));

// Flattens a locale tree the way node-polyglot stores phrases: nested keys
// joined with dots, leaves kept as-is (values may themselves contain dots —
// `status.Waiting...` is a real key).
const flatten = (
    tree: unknown,
    prefix = '',
    out = new Map<string, string>(),
): Map<string, string> => {
    for (const [key, value] of Object.entries(tree ?? {})) {
        const path = prefix ? `${prefix}.${key}` : key;
        if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
            flatten(value, path, out);
        } else {
            out.set(path, String(value));
        }
    }
    return out;
};

const enKeys = flatten(en);
const ruKeys = flatten(ru);

// Calls that resolve a phrase: `tr` from useTranslate, plus the crash-path
// translators (crashOverlay receives `translate`, resetDatabase `crashTranslate`).
const CALL_RE = /(?<![\w$.])(tr|translate|crashTranslate)\(/g;

// The body of the call whose open paren sits at `openIdx` — everything
// between the matching parens, balanced.
const callBody = (text: string, openIdx: number): string => {
    let depth = 0;
    for (let i = openIdx; i < text.length; i++) {
        const c = text[i];
        if (c === '(') depth++;
        else if (c === ')') {
            depth--;
            if (depth === 0) return text.slice(openIdx + 1, i);
        }
    }
    return text.slice(openIdx + 1);
};

// The first argument of the call: the body split at the first comma that
// sits at bracket depth 0, so the options object (`tr('k', { n: 1 })`) is
// never mistaken for part of the key.
const firstArg = (text: string, openIdx: number): string => {
    const body = callBody(text, openIdx);
    let depth = 0;
    for (let i = 0; i < body.length; i++) {
        const c = body[i];
        if (c === '(' || c === '[' || c === '{') depth++;
        else if (c === ')' || c === ']' || c === '}') depth--;
        else if (c === ',' && depth === 0) return body.slice(0, i);
    }
    return body;
};

const lineOf = (text: string, idx: number): number =>
    text.slice(0, idx).split('\n').length;

// A key-shaped literal: dotted path, no spaces. Ternaries inside the first
// argument (crashOverlay picks between two sentences) yield both branches.
const KEY_RE = /^[A-Za-z0-9_.-]+$/;

// Ledger identity of a dynamic expression: whitespace and quote characters
// removed, so a multi-line template and its one-line ledger entry compare
// equal, and `'controls.' + name` folds onto the same identity as
// `` tr(`controls.${name}`) `` would.
const normExpr = (s: string): string => s.replace(/[\s'"`]/g, '');

type Found = {
    statics: { key: string; rel: string; line: number }[];
    dynamics: { template: string; rel: string; line: number }[];
};

const scan = (): Found => {
    const found: Found = { statics: [], dynamics: [] };
    for (const { rel, text } of sources) {
        for (const match of text.matchAll(CALL_RE)) {
            const openIdx = match.index + match[0].length - 1;
            const arg = firstArg(text, openIdx);
            // String concatenation (`tr('controls.' + name)`) is a dynamic key
            // written without a template; detect a `+` outside any literal.
            const outsideLiterals = arg.replace(
                /'[^']*'|"[^"]*"|`[^`]*`/g,
                '',
            );
            if (outsideLiterals.includes('+')) {
                found.dynamics.push({
                    template: normExpr(arg),
                    rel,
                    line: lineOf(text, match.index ?? 0),
                });
                continue;
            }
            for (const lit of arg.matchAll(/'([^']*)'|"([^"]*)"|`([^`]*)`/g)) {
                const value = lit[1] ?? lit[2] ?? lit[3];
                if (value === undefined) continue;
                const line = lineOf(
                    text,
                    openIdx + 1 + (lit.index ?? 0),
                );
                if (value.includes('${')) {
                    // Dynamic: the template text is its ledger identity.
                    found.dynamics.push({
                        template: normExpr(value),
                        rel,
                        line,
                    });
                } else if (KEY_RE.test(value) && value.includes('.')) {
                    found.statics.push({ key: value, rel, line });
                }
            }
        }
    }
    return found;
};

const found = scan();

// The end of a JSX opening tag: the first `>` outside braces and quotes, so
// a `name={...}` expression containing either does not cut the tag short.
const openingTagEnd = (text: string, from: number): number => {
    let depth = 0;
    let quote: string | null = null;
    for (let i = from; i < text.length; i++) {
        const c = text[i];
        if (quote) {
            if (c === '\\') i++;
            else if (c === quote) quote = null;
        } else if (c === "'" || c === '"' || c === '`') {
            quote = c;
        } else if (c === '{') {
            depth++;
        } else if (c === '}') {
            depth--;
        } else if (c === '>' && depth === 0) {
            return i;
        }
    }
    return text.length;
};

// The names actually handed to the Setting* components — the only call sites
// that render `settings.${name}` as a label. The settings enum is wider: its
// remaining members are settings read programmatically and never labelled, so
// they must NOT be demanded from the locales.
const settingLabelNames = (): string[] => {
    const names = new Set<string>();
    for (const { text } of sources) {
        for (const m of text.matchAll(
            /<(SettingNumber|SettingCheckbox|SettingTriState)\b/g,
        )) {
            const start = m.index + m[0].length;
            const tag = text.slice(start, openingTagEnd(text, start));
            for (const nm of tag.matchAll(
                /name=\{\s*settings\.([a-z_]+)\s*\}|name='([a-z_]+)'/g,
            )) {
                names.add(nm[1] ?? nm[2]);
            }
        }
    }
    return [...names].sort();
};

// Dynamic call sites and the concrete keys each one can produce. The domain of
// a dynamic key is whatever its expression evaluates to at runtime; where that
// domain is a closed set it is derived from the source of truth (enums, call
// sites) or listed here. `open` marks a domain that is genuinely open (a
// control name chosen at runtime) — those are covered by the onMissingKey
// recorder in component tests (testUtils.ts) rather than enumerated.
const TIME_UNITS = ['seconds', 'minutes', 'hours', 'days', 'weeks', 'months', 'years'];

const settingNames = settingLabelNames();

const rawDynamicDomains: Record<
    string,
    { keys?: string[]; open?: string }
> = {
    'status.${status}': {
        keys: Object.values(statusEnum).map((s) => `status.${s}`),
    },
    'settings.${name}': {
        keys: settingNames.map((n) => `settings.${n}`),
    },
    'settings.${unit}': { keys: TIME_UNITS.map((u) => `settings.${u}`) },
    'settings.${v}': { keys: TIME_UNITS.map((u) => `settings.${u}`) },
    // GenerationError messageKeys — the union in MiniMaxH3LatentAnchor.ts.
    'errors.${e.messageKey}': {
        keys: ['errors.anchor_overlap', 'errors.anchor_no_room'],
    },
    'moss_bb.text_${textDisplay}': {
        keys: ['moss_bb.text_none', 'moss_bb.text_text', 'moss_bb.text_all'],
    },
    // CANVAS_MODES in MossLayoutEditor.tsx.
    'moss_bb.canvas_${mode}': {
        keys: [
            'moss_bb.canvas_single',
            'moss_bb.canvas_multi_panel',
            'moss_bb.canvas_collage',
        ],
    },
    'moss_bb.type_${item.label}': {
        keys: [
            'moss_bb.type_object',
            'moss_bb.type_character',
            'moss_bb.type_text',
        ],
    },
    'moss_bb.pos_${side}': {
        keys: [
            'moss_bb.pos_left',
            'moss_bb.pos_top',
            'moss_bb.pos_right',
            'moss_bb.pos_bottom',
        ],
    },
    // Snapshot restore: the prefix is `isSession ? 'sessions' : 'presets'`.
    '${prefix}.overflow': {
        keys: ['sessions.overflow', 'presets.overflow'],
    },
    "${isSession ? 'sessions' : 'presets'}.file_lost": {
        keys: ['sessions.file_lost', 'presets.file_lost'],
    },
    // SavePresetDialog: the row error kind, three branches.
    "presets.${row.error==='missing_server'||row.error==='no_local_copy'?row.error:'collect_failed'}":
        {
            keys: [
                'presets.missing_server',
                'presets.no_local_copy',
                'presets.collect_failed',
            ],
        },
    // The archive domains named in the export/import dialogs — the closed set
    // of the registry in `utils/export/domain.ts`.
    'export.domain_${domain}': {
        keys: [
            'export.domain_presets',
            'export.domain_sessions',
            'export.domain_refmods',
            'export.domain_tags',
            'export.domain_settings',
            'export.domain_history',
        ],
    },
    // GenerateButton's text prop; no caller overrides the default today.
    'controls.${text}': { keys: ['controls.generate'] },
    'help.${props.title}': {
        // Every tooltip key is checked against help.* by helpKeys.test.ts.
        open: 'tooltip keys are pinned by helpKeys.test.ts',
    },
    'controls.${props.name}': {
        open: 'control names are form fields; covered by the missing-key recorder',
    },
    'controls.${label || name}': {
        open: 'control names are form fields; covered by the missing-key recorder',
    },
    'controls.${label || props.name}': {
        open: 'control names are form fields; covered by the missing-key recorder',
    },
    'controls.${props.label||props.name}': {
        open: 'control names are form fields; covered by the missing-key recorder',
    },
    'controls.${g.field}': {
        open: 'snapshot group fields are control names; recorder covers them',
    },
    // Concatenated labels (`tr('controls.' + name)`), same open domain.
    'controls.+name': {
        open: 'control names are form fields; covered by the missing-key recorder',
    },
    'controls.+label': {
        open: 'control names are form fields; covered by the missing-key recorder',
    },
};

const dynamicDomains = Object.fromEntries(
    Object.entries(rawDynamicDomains).map(([k, v]) => [normExpr(k), v]),
);

const missingIn = (key: string): string[] => {
    const where: string[] = [];
    if (!enKeys.has(key)) where.push('en');
    if (!ruKeys.has(key)) where.push('ru');
    return where;
};

describe('translation keys', () => {
    it('scans a meaningful number of call sites', () => {
        // Guards the scanner itself: if the call regex ever stops matching,
        // every other test below would pass vacuously.
        expect(found.statics.length).toBeGreaterThan(100);
        expect(settingNames.length).toBeGreaterThan(0);
    });

    it('every literal key exists in en and in ru', () => {
        const problems: string[] = [];
        for (const { key, rel, line } of found.statics) {
            const where = missingIn(key);
            if (where.length) {
                problems.push(`${rel}:${line} '${key}' missing in ${where.join(' and ')}`);
            }
        }
        expect(problems.sort()).toEqual([]);
    });

    it('en and ru define the same key sets', () => {
        const notTranslated = [...enKeys.keys()].filter((k) => !ruKeys.has(k));
        const orphaned = [...ruKeys.keys()].filter((k) => !enKeys.has(k));
        const problems = [
            ...notTranslated.map((k) => `defined in en only: ${k}`),
            ...orphaned.map((k) => `defined in ru only: ${k}`),
        ];
        expect(problems.sort()).toEqual([]);
    });

    it('every dynamic call site is registered with a resolvable domain', () => {
        const problems: string[] = [];
        const seen = new Set<string>();
        for (const { template, rel, line } of found.dynamics) {
            seen.add(template);
            const domain = dynamicDomains[template];
            if (!domain) {
                problems.push(
                    `${rel}:${line} dynamic key \`${template}\` is not registered in dynamicDomains`,
                );
                continue;
            }
            if (domain.open) continue;
            for (const key of domain.keys ?? []) {
                const where = missingIn(key);
                if (where.length) {
                    problems.push(
                        `\`${template}\` (${rel}:${line}) resolves '${key}' missing in ${where.join(' and ')}`,
                    );
                }
            }
        }
        for (const template of Object.keys(dynamicDomains)) {
            if (!seen.has(template)) {
                problems.push(
                    `dynamicDomains entry \`${template}\` matches no call site — remove it`,
                );
            }
        }
        expect(problems.sort()).toEqual([]);
    });
});