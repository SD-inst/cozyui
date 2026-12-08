import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../components/history/db';
import {
    collectPresets,
    collectHistory,
    collectTags,
    collectDomains,
    domainsInRecords,
    recordsPerDomain,
    restore,
} from './domain';
import { hoistBlobs } from './format';
import { buildArchive, readArchive } from './archive';
import {
    EXPORT_FORMAT,
    EXPORT_VERSION,
    Domain,
    Manifest,
    RawRecord,
} from './format';

const makeArchive = async (
    domains: Domain[],
    records: RawRecord[],
): Promise<File> => {
    const { records: hoisted, files } = await hoistBlobs(records);
    const manifest: Manifest = {
        format: EXPORT_FORMAT,
        version: EXPORT_VERSION,
        created: 0,
        domains,
        count: records.length,
        records: hoisted,
        files: [...files.values()].map(
            ({ id, filename, type, size }) => ({ id, filename, type, size }),
        ),
    };
    const blob = await buildArchive(manifest, files);
    return new File([blob], `${domains.join('+')}.zip`);
};

const importArchive = async (
    zip: File,
    domains?: Domain[],
): Promise<number> => {
    const { manifest, files } = await readArchive(zip);
    return restore({ manifest, records: manifest.records, files, domains });
};

const tag = (name: string, alias: string[]) => ({
    name,
    alias,
    index: [name.split(' ')[0], ...alias],
    updatedAt: 1,
});

// These tests exercise the collect → serialize → deserialize → restore
// pipeline and the domain routing (parent + file children, history
// additivity, preset idempotency). They assert on *record metadata*; the
// binary *bytes* round-trip is covered by the pure `archive.test.ts` (and
// `format.test.ts`) because fake-indexeddb degrades stored File/Blob objects
// to plain objects on read-back (a test-env limitation, not a product issue —
// real IndexedDB preserves Blobs).
describe('domain collect → archive → restore round-trip', () => {
    beforeEach(async () => {
        await db.open();
    });
    afterEach(async () => {
        await Promise.all([
            db.taskResults.clear(),
            db.presets.clear(),
            db.presetFiles.clear(),
            db.customTags.clear(),
        ]);
    });

    it('presets: parent + file children restore and re-import is idempotent', async () => {
        const presetId = 'p1';
        await db.presets.add({
            id: presetId,
            name: 'My preset',
            tab: 't2i',
            values: '{}',
            timestamp: 1,
        });
        await db.presetFiles.add({
            id: `${presetId}/lora.safetensors`,
            preset: presetId,
            filename: 'lora.safetensors',
            file: new File(['x'], 'lora.safetensors'),
        });

        const records = await collectPresets([presetId]);
        expect(records).toHaveLength(2); // parent + its file
        const zip = await makeArchive(['presets'], records);

        // Wipe, then import the archive back.
        await db.presetFiles.where('preset').equals(presetId).delete();
        await db.presets.delete(presetId);

        const n = await importArchive(zip);
        expect(n).toBe(2);

        expect((await db.presets.get(presetId))?.name).toBe('My preset');
        const rf = await db.presetFiles.get(`${presetId}/lora.safetensors`);
        expect(rf?.filename).toBe('lora.safetensors');
        expect(rf?.preset).toBe(presetId);

        // Re-import the same archive: idempotent (same ids, no duplicates).
        await importArchive(zip);
        expect(await db.presets.count()).toBe(1);
        expect(
            await db.presetFiles.where('preset').equals(presetId).count(),
        ).toBe(1);
    });

    it('history: import is additive (new auto-id, no clobber)', async () => {
        await db.taskResults.add({
            timestamp: 1,
            duration: 1,
            url: 'a',
            node_id: '1',
            type: 'images',
            mark: 0,
            params: JSON.stringify({ tab: 't2i', values: { model: 'm' } }),
        });
        const before = await db.taskResults.count();
        expect(before).toBe(1);

        const records = await collectHistory();
        const zip = await makeArchive(['history'], records);

        // Import into the same db (no wipe): the record is appended.
        await importArchive(zip);

        expect(await db.taskResults.count()).toBe(before + 1);
    });

    it('tags: a tag round-trips, and re-import replaces the tag of that name', async () => {
        await db.customTags.add(tag('single static shot', ['sss']));
        const zip = await makeArchive(['tags'], await collectTags());

        await db.customTags.put(tag('single static shot', ['sss', 'ssshot']));
        expect(await importArchive(zip)).toBe(1);

        // The archive's version won: the name is the key, so a tag is carried
        // over rather than duplicated next to the one it updates.
        expect(await db.customTags.count()).toBe(1);
        expect(await db.customTags.get('single static shot')).toMatchObject({
            alias: ['sss'],
        });
    });

    it('several domains travel in one archive and only the chosen ones are written', async () => {
        await db.presets.add({
            id: 'p1',
            name: 'My preset',
            tab: 't2i',
            values: '{}',
            timestamp: 1,
        });
        await db.customTags.add(tag('single static shot', ['sss']));

        const records = await collectDomains(['presets', 'tags']);
        expect(records).toHaveLength(2);
        expect(recordsPerDomain(records)).toEqual({
            presets: 1,
            tags: 1,
        });
        const zip = await makeArchive(['presets', 'tags'], records);

        await db.presets.clear();
        await db.customTags.clear();

        // The user unchecks presets: only their own tags come back.
        expect(await importArchive(zip, ['tags'])).toBe(1);
        expect(await db.customTags.count()).toBe(1);
        expect(await db.presets.count()).toBe(0);

        // Asked for everything, the same archive writes everything.
        expect(await importArchive(zip)).toBe(2);
        expect(await db.presets.count()).toBe(1);
    });

    it('history: reading is reported in steps, and a checkpoint can stop it', async () => {
        const add = async (n: number) => {
            for (let i = 0; i < n; i++) {
                await db.taskResults.add({
                    timestamp: 1000 + i,
                    duration: 1,
                    url: `u${i}`,
                    node_id: '1',
                    type: 'images',
                    mark: 0,
                    params: '{}',
                });
            }
        };
        await add(3);

        const steps: number[] = [];
        await collectHistory(undefined, (done) => steps.push(done));
        expect(steps[0]).toBe(0);
        expect(steps.at(-1)).toBe(3);

        // The exporter's Interrupt is a checkpoint that throws: the read stops
        // there, so an export that was cancelled gathers nothing to write out.
        await expect(
            collectHistory(undefined, () => {
                throw new Error('stop');
            }),
        ).rejects.toThrow('stop');
    });

    it('collectDomains walks the domains as slices of one progress bar', async () => {
        await db.presets.add({
            id: 'p1',
            name: 'My preset',
            tab: 't2i',
            values: '{}',
            timestamp: 1,
        });
        await db.customTags.add(tag('single static shot', ['sss']));

        const seen: number[] = [];
        const records = await collectDomains(
            ['presets', 'tags'],
            (done, total) => seen.push(done / total),
        );
        expect(records).toHaveLength(2);
        expect(seen[0]).toBe(0);
        expect(seen.at(-1)).toBe(1);
    });

    it('an archive that carries no records at all imports as nothing', async () => {
        // The archive of a section the user picked but that was empty. Writing
        // it back must not open a database transaction over no tables at all —
        // Dexie refuses that outright.
        const zip = await makeArchive(['presets'], []);
        await expect(importArchive(zip)).resolves.toBe(0);
    });

    it('a domain that held nothing is not named by the archive', async () => {
        await db.presets.add({
            id: 'p1',
            name: 'My preset',
            tab: 't2i',
            values: '{}',
            timestamp: 1,
        });
        // tags: nothing in them, though the user picked them.
        const records = await collectDomains(['presets', 'tags']);
        expect(domainsInRecords(records)).toEqual(['presets']);
        // And an export that gathered nothing at all names nothing — which is
        // the exporter's signal not to write such an archive in the first place.
        expect(domainsInRecords([])).toEqual([]);
    });

    it('an archive that names its domain the old way still imports', async () => {
        await db.customTags.add(tag('single static shot', ['sss']));
        const records = await collectTags();
        const { records: hoisted, files } = await hoistBlobs(records);
        // A v1 manifest: one `domain`, no `domains` list.
        const manifest = {
            format: EXPORT_FORMAT,
            version: 1,
            created: 0,
            domain: 'tags' as Domain,
            count: records.length,
            records: hoisted,
            files: [] as Manifest['files'],
        };
        const zip = new File(
            [await buildArchive(manifest as unknown as Manifest, files)],
            'tags.zip',
        );

        await db.customTags.clear();
        expect(await importArchive(zip)).toBe(1);
        expect(await db.customTags.count()).toBe(1);
    });
});
