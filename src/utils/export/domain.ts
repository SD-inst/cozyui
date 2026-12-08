import { Table } from 'dexie';
import { db } from '../../components/history/db';
import {
    Domain,
    Manifest,
    RawRecord,
    manifestDomains,
    unhoistBlobs,
} from './format';

// ---- Collect (gather records + their file children for a set of ids) ----
// Passing no ids means "all" for that domain.

export const collectHistory = async (ids?: number[]): Promise<RawRecord[]> => {
    const recs =
        ids === undefined
            ? await db.taskResults.toArray()
            : await db.taskResults.where('id').anyOf(ids).toArray();
    return recs.map((r) => ({ table: 'taskResults', key: r.id, value: r }));
};

export const collectPresets = async (ids?: string[]): Promise<RawRecord[]> => {
    const presets =
        ids === undefined
            ? await db.presets.toArray()
            : await db.presets.where('id').anyOf(ids).toArray();
    const presetIds = presets.map((p) => p.id);
    const files = presetIds.length
        ? await db.presetFiles.where('preset').anyOf(presetIds).toArray()
        : [];
    const out: RawRecord[] = presets.map((p) => ({
        table: 'presets',
        key: p.id,
        value: p,
    }));
    out.push(
        ...files.map((f) => ({ table: 'presetFiles', key: f.id, value: f })),
    );
    return out;
};

export const collectSessions = async (ids?: string[]): Promise<RawRecord[]> => {
    const sessions =
        ids === undefined
            ? await db.sessions.toArray()
            : await db.sessions.where('id').anyOf(ids).toArray();
    const sessionIds = sessions.map((s) => s.id);
    const files = sessionIds.length
        ? await db.sessionFiles.where('session').anyOf(sessionIds).toArray()
        : [];
    const out: RawRecord[] = sessions.map((s) => ({
        table: 'sessions',
        key: s.id,
        value: s,
    }));
    out.push(
        ...files.map((f) => ({
            table: 'sessionFiles',
            key: f.id,
            value: f,
        })),
    );
    return out;
};

export const collectRefMods = async (ids?: string[]): Promise<RawRecord[]> => {
    const mods =
        ids === undefined
            ? await db.refMods.toArray()
            : await db.refMods.where('id').anyOf(ids).toArray();
    const modIds = mods.map((m) => m.id);
    const files = modIds.length
        ? await db.refModFiles.where('mod').anyOf(modIds).toArray()
        : [];
    const out: RawRecord[] = mods.map((m) => ({
        table: 'refMods',
        key: m.id,
        value: m,
    }));
    out.push(
        ...files.map((f) => ({ table: 'refModFiles', key: f.id, value: f })),
    );
    return out;
};

export const collectSettings = async (): Promise<RawRecord[]> => {
    const recs = await db.settings.toArray();
    // Rows named `schema.*` are migration markers of this database rather than
    // user settings: carrying one into another database would talk it out of a
    // migration it still needs.
    return recs
        .filter((r) => !r.name.startsWith('schema.'))
        .map((r) => ({ table: 'settings', key: r.name, value: r }));
};

export const collectTags = async (ids?: string[]): Promise<RawRecord[]> => {
    const tags =
        ids === undefined
            ? await db.customTags.toArray()
            : await db.customTags.where('name').anyOf(ids).toArray();
    return tags.map((t) => ({ table: 'customTags', key: t.name, value: t }));
};

// What one section of the app contributes to an archive. Everything the
// exporter, the importer and the dialogs need to know about a domain lives in
// this registry, so a new section is one entry here rather than a change in
// each of them.
export interface DomainSpec {
    // Tables the domain's records live in. The first is the parent; the rest
    // are its file children.
    tables: string[];
    // Records to write out. No ids means "everything the user has".
    collect(ids?: string[] | number[]): Promise<RawRecord[]>;
    // How many items there are to export, counted on the parent table so a
    // preset and the files hanging off it count as one.
    count(): Promise<number>;
    // Whether the export dialog offers the domain switched on. History carries
    // the generated files with it and dwarfs everything else, and an archive is
    // usually wanted for the small things, so it starts off.
    defaultOn: boolean;
}

export const DOMAINS: Record<Domain, DomainSpec> = {
    history: {
        tables: ['taskResults'],
        collect: collectHistory,
        count: () => db.taskResults.count(),
        defaultOn: false,
    },
    presets: {
        tables: ['presets', 'presetFiles'],
        collect: collectPresets,
        count: () => db.presets.count(),
        defaultOn: true,
    },
    sessions: {
        tables: ['sessions', 'sessionFiles'],
        collect: collectSessions,
        count: () => db.sessions.count(),
        defaultOn: true,
    },
    refmods: {
        tables: ['refMods', 'refModFiles'],
        collect: collectRefMods,
        count: () => db.refMods.count(),
        defaultOn: true,
    },
    tags: {
        tables: ['customTags'],
        collect: collectTags,
        count: () => db.customTags.count(),
        defaultOn: true,
    },
    settings: {
        tables: ['settings'],
        collect: collectSettings,
        count: () =>
            db.settings.filter((s) => !s.name.startsWith('schema.')).count(),
        defaultOn: true,
    },
};

// The order the domains are listed in, wherever they are listed: the things
// picked together first, and the one heavy thing that starts off unchecked
// last.
export const DOMAIN_ORDER: Domain[] = [
    'presets',
    'sessions',
    'refmods',
    'tags',
    'settings',
    'history',
];

// Which tables each domain touches (used to validate an incoming archive and
// to scope the restore transaction).
export const DOMAIN_TABLES: Record<Domain, string[]> = Object.fromEntries(
    DOMAIN_ORDER.map((d) => [d, DOMAINS[d].tables]),
) as Record<Domain, string[]>;

// The domain a table belongs to — what routes a record of an archive back to
// the section it came from.
const TABLE_DOMAIN: Record<string, Domain> = Object.fromEntries(
    DOMAIN_ORDER.flatMap((d) => DOMAINS[d].tables.map((t) => [t, d])),
);
export const domainOfTable = (table: string): Domain | undefined =>
    TABLE_DOMAIN[table];

const TABLES: Record<string, Table<any, any>> = {
    taskResults: db.taskResults,
    presets: db.presets,
    presetFiles: db.presetFiles,
    sessions: db.sessions,
    sessionFiles: db.sessionFiles,
    refMods: db.refMods,
    refModFiles: db.refModFiles,
    customTags: db.customTags,
    settings: db.settings,
};

const getTable = (name: string): Table<any, any> => {
    const table = TABLES[name];
    if (!table) {
        throw new Error(`Unknown table: ${name}`);
    }
    return table;
};

// Everything several domains hold, in one list — what an archive carrying more
// than one domain is built from.
export const collectDomains = async (
    domains: Domain[],
): Promise<RawRecord[]> => {
    const out: RawRecord[] = [];
    for (const domain of domains) {
        out.push(...(await DOMAINS[domain].collect()));
    }
    return out;
};

// How many items of an archive belong to each of its domains — what the import
// dialog lists next to each name, read off the archive rather than the
// database, since that is what is about to be written. Only the parent row of
// each item counts: a preset and the files hanging off it are one thing.
export const recordsPerDomain = (records: RawRecord[]): Partial<Record<Domain, number>> => {
    const counts: Partial<Record<Domain, number>> = {};
    for (const record of records) {
        const domain = domainOfTable(record.table);
        if (domain && DOMAIN_TABLES[domain][0] === record.table) {
            counts[domain] = (counts[domain] ?? 0) + 1;
        }
    }
    return counts;
};

// ---- Restore (write an incoming archive's records into the DB) ----
// History is additive (auto-id); the other domains are idempotent (same UUID).
// `domains` picks which of the archive's domains to write — the user is asked
// when the archive carries more than one; by default all of them are written.
export const restore = async (
    ser: {
        manifest: Manifest;
        records: RawRecord[];
        files: Map<string, { bytes: Uint8Array; filename: string; type: string }>;
        domains?: Domain[];
    },
    onProgress?: (done: number, total: number) => void,
): Promise<number> => {
    const { manifest, records, files } = ser;
    const wanted = new Set(ser.domains ?? manifestDomains(manifest));
    for (const domain of wanted) {
        if (!DOMAIN_TABLES[domain]) {
            throw new Error(`Unknown domain: ${domain}`);
        }
    }
    const chosen = records.filter((r) => {
        const domain = domainOfTable(r.table);
        if (!domain) {
            throw new Error(`Unknown table in archive: ${r.table}`);
        }
        return wanted.has(domain);
    });
    const unhoisted = unhoistBlobs(chosen, files);
    const usedTables = [...new Set(unhoisted.map((r) => r.table))];
    let n = 0;
    await db.transaction(
        'rw',
        usedTables.map((t) => getTable(t)),
        async () => {
            for (const rec of unhoisted) {
                if (rec.table === 'taskResults') {
                    // Additive: drop the original auto-id so Dexie assigns a
                    // new one (re-import appends rather than clobbers).
                    const rest = { ...(rec.value as any) };
                    delete rest.id;
                    await db.taskResults.add(rest);
                } else {
                    await getTable(rec.table).put(rec.value);
                }
                n += 1;
                onProgress?.(n, unhoisted.length);
            }
        },
    );
    return n;
};
