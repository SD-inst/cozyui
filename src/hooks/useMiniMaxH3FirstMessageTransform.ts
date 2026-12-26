import { useCallback, useMemo } from 'react';
import { useWatch } from 'react-hook-form';
import { reduceAspect } from '../utils/aspect';
import {
    resolveAttachments,
    type mediaFieldType,
} from '../components/chat/chatAssets';
import {
    buildH3AssetMapping,
    type h3AssetFieldsType,
} from '../components/chat/h3Assets';
import { useRefModMeta } from './useRefMods';
import { useLLMConfig } from './useLLMConfig';

type optionsType = {
    /**
     * The fields the chat attaches, in the order it attaches them — the very
     * array the tab hands to `ChatComponent`, so the labels written below can
     * only ever name a thumbnail the model was actually given.
     */
    fields: mediaFieldType[];
    /** Which of those fields hold which kind of reference. */
    assets: h3AssetFieldsType;
    lengthField?: string;
    lengthDefault?: number;
    /** Left out on a tab whose output has no shape to state (the audio tab). */
    aspectField?: string;
    aspectDefault?: string;
};

/**
 * The first message of an H3 generation dialog.
 *
 * Above the description it states what the run is being asked for — its length,
 * its shape — and then the `mapping:` section: the labels the caption is
 * allowed to cite and the file each of them names. The labels are what the
 * conditioning node will read back, and their numbers come out of the wiring,
 * not out of the order the chat happened to attach things in, so writing them
 * here is the only place they can be gotten right.
 */
export const useMiniMaxH3FirstMessageTransform = ({
    fields,
    assets,
    lengthField = 'length',
    lengthDefault = 5,
    aspectField,
    aspectDefault = '16:9 (Widescreen)',
}: optionsType) => {
    const length = useWatch({ name: lengthField, defaultValue: lengthDefault });
    const aspectRatio = useWatch({
        name: aspectField ?? 'aspect_ratio',
        defaultValue: aspectDefault,
    });
    // With the custom-resolution toggle on, the canvas is the picked size, not
    // the aspect list — the caption is composed for that shape, so the chat is
    // told its reduced W:H.
    const customResolution = useWatch({ name: 'custom_resolution' });
    const aspect =
        customResolution?.enabled &&
        customResolution.width &&
        customResolution.height
            ? reduceAspect(customResolution.width, customResolution.height)
            : aspectField
              ? aspectRatio.split(' ')[0]
              : undefined;

    // Every field the mapping speaks of, attached or not: a row the chat hides
    // still owns a label, so its value has to be read as well.
    const names = useMemo(
        () => [
            ...new Set([
                ...fields.map((field) => field.name),
                ...Object.values(assets).filter(Boolean) as string[],
            ]),
        ],
        [fields, assets],
    );
    const watched = useWatch({ name: names }) as unknown[];
    const values = useMemo(
        () =>
            Object.fromEntries(names.map((name, idx) => [name, watched[idx]])),
        [names, watched],
    );

    const modIds = useMemo(
        () =>
            fields
                .filter((field) => field.idbMod)
                .flatMap((field) =>
                    ((values[field.name] as any[] | undefined) ?? []).map(
                        (entry) =>
                            typeof entry?.id === 'string'
                                ? entry.id
                                : undefined,
                    ),
                ),
        [fields, values],
    );
    const modMeta = useRefModMeta(modIds);
    const modKinds = useMemo(
        () =>
            Object.fromEntries(
                Object.entries(modMeta).map(([id, mod]) => [id, mod.kind]),
            ),
        [modMeta],
    );

    const llmConfig = useLLMConfig();
    const attachments = useMemo(
        () =>
            resolveAttachments(fields, values, {
                supportsVideo: !!llmConfig?.supportsVideo,
                supportsAudio: !!llmConfig?.supportsAudio,
            }),
        [fields, values, llmConfig],
    );

    return useCallback(
        (text: string) => {
            const lines: string[] = [];
            // A still image is what a length of 0 asks the tab for, and there is
            // no duration to write into a caption of one.
            if (length !== 0) {
                lines.push(`length=${length}`);
            }
            if (aspect) {
                lines.push(`aspect=${aspect}`);
            }
            const mapping = buildH3AssetMapping(
                assets,
                values,
                attachments,
                modKinds,
            );
            if (mapping) {
                lines.push(mapping);
            }
            lines.push(`description=${text}`);
            return lines.join('\n');
        },
        [length, aspect, assets, values, attachments, modKinds],
    );
};
