import { useCallback, useMemo } from 'react';
import { useWatch } from 'react-hook-form';
import { drama3Cast, formatDrama3SpeakersLine } from '../utils/drama3';

/**
 * The first Drama 3 chat message carries the cast: every speaker's character
 * name with the `<|speaker:N|>` tag that performs them, so the model can write
 * the tags itself and understand a later "Bob answers him". With no speaker
 * listed the model writes plain text, which is what a single random voice
 * expects.
 */
export const useDrama3FirstMessageTransform = () => {
    const speakers = useWatch({ name: 'speakers' });
    const line = useMemo(() => formatDrama3SpeakersLine(drama3Cast(speakers)), [
        speakers,
    ]);

    return useCallback(
        (text: string) => {
            const lines: string[] = [];
            if (line) {
                lines.push(`speakers=${line}`);
            }
            lines.push(`description=${text}`);
            return lines.join('\n');
        },
        [line],
    );
};
