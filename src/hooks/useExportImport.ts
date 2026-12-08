import { useCallback, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useTranslate } from '../i18n/I18nContext';
import { buildArchive, readArchive } from '../utils/export/archive';
import { collectDomains, recordsPerDomain, restore } from '../utils/export/domain';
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

// What an archive offers to import: a domain and how many records of it are in
// there. The importer shows these to the user when there is more than one.
export type ImportOption = { domain: Domain; count: number };

// Shared export/import logic. `doExport` runs collect → hoist → zip → download
// for one domain whose records the caller has already narrowed down (a panel
// exporting its current filter); `doExportDomains` does the same for whole
// domains taken from the registry, which is what the all-in-one archive is.
// `doImport` reads a zip and restores it. All report progress and honor an
// interrupt flag. `quiet` (single-item export) skips the progress UI.
export const useExportImport = () => {
    const tr = useTranslate();
    const [progress, setProgress] = useState(0);
    const interrupt = useRef(false);
    const interrupted = useCallback(
        () => new Error(tr('errors.interrupted')),
        [tr],
    );

    const runExport = useCallback(
        async (
            domains: Domain[],
            collect: () => Promise<RawRecord[]>,
            opts?: { quiet?: boolean; name?: string },
        ) => {
            interrupt.current = false;
            const quiet = opts?.quiet;
            if (!quiet) {
                setProgress(0);
            }
            try {
                const records = await collect();
                const { records: hoisted, files } = await hoistBlobs(
                    records,
                    (done, total) => {
                        if (interrupt.current) {
                            throw interrupted();
                        }
                        if (!quiet) {
                            setProgress(Math.round((done / total) * 50));
                        }
                    },
                );
                if (interrupt.current) {
                    return;
                }
                const manifest: Manifest = {
                    format: EXPORT_FORMAT,
                    version: EXPORT_VERSION,
                    created: Date.now(),
                    domains,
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
                    if (interrupt.current) {
                        throw interrupted();
                    }
                    if (!quiet) {
                        setProgress(50 + Math.round((done / total) * 50));
                    }
                });
                if (interrupt.current) {
                    return;
                }
                download(blob, opts?.name ?? `${domains.join('+')}.zip`);
                toast.success(tr('export.exported', { n: records.length }));
            } catch (e) {
                if (!interrupt.current) {
                    toast.error(tr('toasts.error_exporting', { err: String(e) }));
                    console.error(e);
                }
            } finally {
                if (!quiet) {
                    setProgress(0);
                }
            }
        },
        [tr, interrupted],
    );

    const doExport = useCallback(
        (
            domain: Domain,
            collect: () => Promise<RawRecord[]>,
            opts?: { quiet?: boolean; name?: string },
        ) => runExport([domain], collect, opts),
        [runExport],
    );

    const doExportDomains = useCallback(
        (domains: Domain[], opts?: { name?: string }) =>
            runExport(domains, () => collectDomains(domains), opts),
        [runExport],
    );

    const doImport = useCallback(
        async (
            file: File,
            opts?: {
                // Write only this domain: what a panel's own import button does.
                domain?: Domain;
                // Ask the user which domains to write. Called only when the
                // archive carries more than one and no `domain` was fixed.
                pick?: (options: ImportOption[]) => Promise<Domain[]>;
            },
        ) => {
            interrupt.current = false;
            setProgress(0);
            try {
                const { manifest, files } = await readArchive(file, (done, total) => {
                    if (interrupt.current) {
                        throw interrupted();
                    }
                    setProgress(Math.round((done / total) * 50));
                });
                const inArchive = manifestDomains(manifest);
                if (!inArchive.length) {
                    toast.error(tr('import.no_domains'));
                    return;
                }
                let domains = inArchive;
                if (opts?.domain) {
                    if (!domains.includes(opts.domain)) {
                        toast.error(
                            tr('toasts.import_domain_mismatch', {
                                got: domains.join(', '),
                                want: opts.domain,
                            }),
                        );
                        return;
                    }
                    domains = [opts.domain];
                } else if (domains.length > 1 && opts?.pick) {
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
                const n = await restore(
                    { manifest, records: manifest.records, files, domains },
                    (done, total) => {
                        if (interrupt.current) {
                            throw interrupted();
                        }
                        setProgress(50 + Math.round((done / total) * 50));
                    },
                );
                toast.success(tr('import.imported', { n }));
            } catch (e) {
                if (!interrupt.current) {
                    toast.error(tr('toasts.error_importing', { err: String(e) }));
                    console.error(e);
                }
            } finally {
                setProgress(0);
            }
        },
        [tr, interrupted],
    );

    return { progress, interrupt, doExport, doExportDomains, doImport };
};
