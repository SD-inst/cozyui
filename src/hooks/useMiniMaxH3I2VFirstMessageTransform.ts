import { useCallback } from 'react';
import { useWatch } from 'react-hook-form';
import { reduceAspect } from '../utils/aspect';
import {
    formatRefModsLine,
    useRefModsForChat,
} from './useRefMods';

export const useMiniMaxH3I2VFirstMessageTransform = () => {
    const length = useWatch({ name: 'length', defaultValue: 5 });
    const aspectRatio = useWatch({
        name: 'aspect_ratio',
        defaultValue: '16:9 (Widescreen)',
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
            : aspectRatio.split(' ')[0];
    const firstFrame = useWatch({ name: 'first_frame' });
    const lastFrame = useWatch({ name: 'last_frame' });
    const refMods = useRefModsForChat('refmods');

    return useCallback(
        (text: string) => {
            const lines: string[] = [];
            if (length !== 0) {
                lines.push(`length=${length}`);
            }
            lines.push(`aspect=${aspect}`);
            let picture = 0;
            if (firstFrame) {
                lines.push(`first_image=Picture ${++picture}`);
            }
            if (lastFrame) {
                lines.push(`last_image=Picture ${++picture}`);
            }
            // The keyframes come first, so ref mods start after them.
            if (refMods.length) {
                lines.push(`refmods=${formatRefModsLine(refMods, picture)}`);
            }
            lines.push(`description=${text}`);
            return lines.join('\n');
        },
        [length, aspect, firstFrame, lastFrame, refMods],
    );
};
