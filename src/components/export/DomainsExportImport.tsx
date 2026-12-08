import { useCallback, useState } from 'react';
import { useTranslate } from '../../i18n/I18nContext';
import { ImportOption, useExportImport } from '../../hooks/useExportImport';
import { DOMAIN_ORDER, DOMAINS } from '../../utils/export/domain';
import { Domain, archiveFilename } from '../../utils/export/format';
import { DomainOption, DomainPicker } from './DomainPicker';
import { ExportImportButtons } from './ExportImportButtons';

// The name of an all-in-one archive: the app, the day, nothing else to guess.
const archiveName = () =>
    archiveFilename(`cozyui ${new Date().toISOString().slice(0, 10)}`);

// Export and import of everything the user has built, from the settings: one
// archive carrying a choice of domains. Exporting asks which ones to put in
// (everything except history, which carries the generated files and dwarfs the
// rest); importing asks only when the archive holds more than one domain,
// because then it is a question of which of them the user means.
export const DomainsExportImport = () => {
    const tr = useTranslate();
    const state = useExportImport();
    const [exportAsk, setExportAsk] = useState<DomainOption[] | null>(null);
    const [importAsk, setImportAsk] = useState<{
        options: DomainOption[];
        resolve: (domains: Domain[]) => void;
    } | null>(null);

    const askExport = async () => {
        setExportAsk(
            await Promise.all(
                DOMAIN_ORDER.map(async (domain) => ({
                    domain,
                    count: await DOMAINS[domain].count(),
                })),
            ),
        );
    };

    // The importer has already read the archive by the time it knows there is
    // something to choose between, so it waits here for the user to answer.
    const pick = useCallback(
        (options: ImportOption[]) =>
            new Promise<Domain[]>((resolve) => setImportAsk({ options, resolve })),
        [],
    );

    return (
        <>
            <ExportImportButtons
                state={state}
                onExport={askExport}
                onImportFile={(file) => state.doImport(file, { pick })}
            />

            {exportAsk && (
                <DomainPicker
                    title={tr('export.domains_title')}
                    hint={tr('export.domains_hint')}
                    options={exportAsk}
                    initial={DOMAIN_ORDER.filter((d) => DOMAINS[d].defaultOn)}
                    confirmLabel={tr('controls.ok')}
                    onConfirm={(domains) => {
                        setExportAsk(null);
                        state.doExportDomains(domains, { name: archiveName() });
                    }}
                    onClose={() => setExportAsk(null)}
                />
            )}

            {importAsk && (
                <DomainPicker
                    title={tr('import.domains_title')}
                    hint={tr('import.domains_hint')}
                    options={importAsk.options}
                    initial={importAsk.options.map((o) => o.domain)}
                    confirmLabel={tr('controls.ok')}
                    onConfirm={(domains) => {
                        importAsk.resolve(domains);
                        setImportAsk(null);
                    }}
                    onClose={() => {
                        importAsk.resolve([]);
                        setImportAsk(null);
                    }}
                />
            )}
        </>
    );
};
