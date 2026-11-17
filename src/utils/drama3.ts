// Drama 3 speaks for the voice wired into the same slot: the voice in
// `voices.voiceN` performs `<|speaker:N|>`. The array position of a speaker is
// therefore its node slot, its badge number minus one, and its tag number all
// at once, so nothing here may renumber the entries — a skipped or empty slot
// keeps its number, and the tag the chat writes still matches the graph.
export const DRAMA3_MAX_VOICES = 16;

export type drama3SpeakerType = {
    /** Reference clip of the voice to clone; empty means the model invents one. */
    audio?: string;
    /** Character name, used to talk about this speaker in the chat. */
    character?: string;
    skip?: boolean;
};

export type drama3CastEntryType = {
    /** 0-based speaker number: the node slot and the `<|speaker:N|>` number. */
    index: number;
    /** Character name for the chat; empty when the user left the field blank. */
    name: string;
    audio: string;
};

/**
 * The speakers the run and the chat agree on: every entry that is not skipped
 * and brings either a clip or a name, each with the position it holds in the
 * array. An entry with a name but no clip is still cast — the text says who
 * speaks, and the model gives that speaker a voice of its own.
 */
export const drama3Cast = (
    speakers: unknown,
    max: number = DRAMA3_MAX_VOICES,
): drama3CastEntryType[] => {
    const cast: drama3CastEntryType[] = [];
    (Array.isArray(speakers) ? (speakers as drama3SpeakerType[]) : []).forEach(
        (entry, index) => {
            if (index >= max || entry?.skip) {
                return;
            }
            const name =
                typeof entry?.character === 'string'
                    ? entry.character.trim()
                    : '';
            const audio = typeof entry?.audio === 'string' ? entry.audio : '';
            if (name || audio) {
                cast.push({ index, name, audio });
            }
        },
    );
    return cast;
};

/**
 * The cast line of the first chat message: which name belongs to which tag, so
 * the model can write the tags and answer a later "make Anna whisper". An
 * unnamed speaker is listed by its position, which is still a name the user can
 * point at ("the second one").
 */
export const formatDrama3SpeakersLine = (
    cast: drama3CastEntryType[],
): string =>
    cast
        .map(
            (entry) =>
                `${entry.name || 'Speaker ' + (entry.index + 1)} = <|speaker:${entry.index}|>`,
        )
        .join(', ');
