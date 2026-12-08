import { useCallback, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useTranslate } from '../i18n/I18nContext';
import { buildArchive, readArchive } from '../utils/export/archive';
import {
    Progress,
    collectDomains,
    domainsInRecords,
    recordsPerDomain,
    restore,
} from '../utils/export/domain';
import {
    EXPORT_FORMAT,
    EXPORT_VERSION,
    Domain,
    Manifest,
    RawRecord,
    hoistBlobs,
    manifestDomains,
} from '../utils/export/format';

const download = (blob: Blob, name: string) => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};

// A run that ends without producing anything — cancelled, or with nothing to
// produce in the first place — has to be as loud as a finished one: the dialog
// it ran in vanishes in the same moment, and a notice that flashes by leaves
// the user guessing whether the archive was written or read after all.
const NOTICE_TOAST = { duration: 7000 };

// What an archive offers to import: a domain and how many records of it are in
// there. The importer shows these to the user when there is more than one.
export type ImportOption = { domain: Domain; count: number };

// What the work is busy with, so the dialog can say it: reading the database,
// packing the archive, writing the database back.
export type WorkPhase = 'collecting' | 'packing' | 'unpacking' | 'writing';

// Shared export/import logic. `doExport` runs collect → hoist → zip → download
// for records the caller has picked out itself — one preset, one session — and
// `doExportDomains` does the same for whole domains taken from the registry,
// which is what the all-in-one archive of the settings is. Either way the
// archive names the domains its records actually come from, and nothing is
// written when they come from none. `doImport` reads a zip and restores the
// domains of it the user agreed to.
//
// Every step is interruptible and reports progress: an interrupted export
// downloads nothing at all, and an interrupted import leaves the database as it
// was, because the restore is one transaction that is rolled back. Both say so
// in a toast, so a cancelled run is never mistaken for a finished one.
// `quiet` (single-item export) skips the UI.
export const useExportImport = () => {
    const tr = useTranslate();
    const [progress, setProgress] = useState(0);
    const [phase, setPhase] = useState<WorkPhase | null>(null);
    const interrupt = useRef(false);
    const interrupted = useCallback(
        () => new Error(tr('errors.interrupted')),
        [tr],
    );

    const runExport = useCallback(
        async (
            collect: (onProgress?: Progress) => Promise<RawRecord[]>,
            opts?: { quiet?: boolean; name?: string },
        ) => {
            interrupt.current = false;
            const quiet = opts?.quiet;
            if (!quiet) {
                setProgress(0);
                setPhase('collecting');
            }
            // Reading the database and its files fills the first 70%, packing
            // the rest: the bar has to move while the user is still deciding
            // whether to press Interrupt.
            const stopped = () => {
                if (interrupt.current) {
                    throw interrupted();
                }
            };
            // A section with nothing in it reports no steps at all; its slice
            // of the bar is simply over.
            const part = (done: number, total: number) =>
                Math.round((total ? done / total : 1) * 100) / 100;
            try {
                const records = await collect((done, total) => {
                    stopped();
                    if (!quiet) {
                        setProgress(Math.round(part(done, total) * 40));
                    }
                });
                const { records: hoisted, files } = await hoistBlobs(
                    records,
                    (done, total) => {
                        stopped();
                        if (!quiet) {
                            setProgress(40 + Math.round(part(done, total) * 30));
                        }
                    },
                );
                // Only the sections that really have something go into the
                // archive: it names what it carries, and a section that was
                // empty carries nothing. An archive of nothing at all would be
                // a file the user then wonders about.
                const carried = domainsInRecords(hoisted);
                if (!carried.length) {
                    toast(tr('export.empty'), NOTICE_TOAST);
                    return;
                }
                if (!quiet) {
                    setPhase('packing');
                }
                const manifest: Manifest = {
                    format: EXPORT_FORMAT,
                    version: EXPORT_VERSION,
                    created: Date.now(),
                    domains: carried,
                    count: records.length,
                    records: hoisted,
                    files: [...files.values()].map(
                        ({ id, filename, type, size }) => ({
                            id,
                            filename,
                            type,
                            size,
                        }),
                    ),
                };
                const blob = await buildArchive(manifest, files, (done, total) => {
                    stopped();
                    if (!quiet) {
                        setProgress(70 + Math.round((done / total) * 30));
                    }
                });
                // Checked once more right before the file is handed over: an
                // archive the user cancelled must not appear in their downloads.
                stopped();
                download(blob, opts?.name ?? `${carried.join('+')}.zip`);
                toast.success(tr('export.exported', { n: records.length }));
            } catch (e) {
                if (!interrupt.current) {
                    toast.error(tr('toasts.error_exporting', { err: String(e) }));
                    console.error(e);
                } else if (!quiet) {
                    toast.error(tr('export.cancelled'), NOTICE_TOAST);
                }
            } finally {
                if (!quiet) {
                    setProgress(0);
                    setPhase(null);
                }
            }
        },
        [tr, interrupted],
    );

    const doExport = useCallback(
        (
            collect: (onProgress?: Progress) => Promise<RawRecord[]>,
            opts?: { quiet?: boolean; name?: string },
        ) => runExport(collect, opts),
        [runExport],
    );

    const doExportDomains = useCallback(
        (domains: Domain[], opts?: { name?: string }) =>
            runExport((onProgress) => collectDomains(domains, onProgress), opts),
        [runExport],
    );

    const doImport = useCallback(
        async (
            file: File,
            opts?: {
                // Ask the user which domains to write. Called only when the
                // archive carries more than one.
                pick?: (options: ImportOption[]) => Promise<Domain[]>;
            },
        ) => {
            interrupt.current = false;
            setProgress(0);
            setPhase('unpacking');
            const stopped = () => {
                if (interrupt.current) {
                    throw interrupted();
                }
            };
            try {
                const { manifest, files } = await readArchive(file, (done, total) => {
                    stopped();
                    setProgress(Math.round((done / total) * 50));
                });
                if (!manifest.records.length) {
                    // An archive with no records — written by an older build,
                    // or by hand. There is nothing to write back, and the
                    // database would be asked for a transaction over nothing.
                    toast(tr('import.empty'), NOTICE_TOAST);
                    return;
                }
                const inArchive = manifestDomains(manifest);
                if (!inArchive.length) {
                    toast.error(tr('import.no_domains'));
                    return;
                }
                let domains = inArchive;
                if (domains.length > 1 && opts?.pick) {
                    // One domain needs no asking: there is only one thing the
                    // archive can mean.
                    const counts = recordsPerDomain(manifest.records);
                    domains = await opts.pick(
                        domains.map((domain) => ({
                            domain,
                            count: counts[domain] ?? 0,
                        })),
                    );
                    if (!domains.length) {
                        return;
                    }
                }
                setPhase('writing');
                // One transaction: an interrupted restore is rolled back, so
                // the database keeps whatever it held before.
                const n = await restore(
                    { manifest, records: manifest.records, files, domains },
                    (done, total) => {
                        stopped();
                        setProgress(50 + Math.round((done / total) * 50));
                    },
                );
                if (!n) {
                    // An old archive can name a domain it never filled, and the
                    // user can pick exactly that one. Saying "imported 0" would
                    // read as a success that did something.
                    toast(tr('import.empty'), NOTICE_TOAST);
                    return;
                }
                toast.success(tr('import.imported', { n }));
            } catch (e) {
                if (!interrupt.current) {
                    toast.error(tr('toasts.error_importing', { err: String(e) }));
                    console.error(e);
                } else {
                    toast.error(tr('import.cancelled'), NOTICE_TOAST);
                }
            } finally {
                setProgress(0);
                setPhase(null);
            }
        },
        [tr, interrupted],
    );

    return { progress, phase, interrupt, doExport, doExportDomains, doImport };
};
