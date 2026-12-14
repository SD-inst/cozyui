import { Workflow } from '../../api/graph';
import { insertGraph } from '../../api/utils';
import { controlType } from '../../redux/config';

/**
 * Put a recording's ABC score in front of the music stage, which then performs
 * something new over it: the melody and the chords come from the recording,
 * everything else from the caption. The score is transcribed on the way —
 * `LoadAudio` into `SheetSage2AudioToABC`, whose output is what the consumer
 * reads as its `abc` input.
 *
 * The chain is inserted only when there is a recording to transcribe. A
 * `LoadAudio` naming nothing fails validation, and the music node is reachable
 * from the output in every run, so a cover that was not chosen must leave no
 * trace of it rather than an empty node.
 */
export const applyAbcCover = (
    api: Workflow,
    filename: string,
    control: controlType,
): void => {
    if (
        !filename ||
        !control.consumer_node_id ||
        !control.consumer_field ||
        !control.encoder_name ||
        !control.abc_mode
    ) {
        return;
    }
    const base = insertGraph(api, {
        ':audio': {
            inputs: { audio: filename },
            class_type: 'LoadAudio',
            _meta: { title: 'Load Audio' },
        },
        ':encoder': {
            inputs: { audio_encoder_name: control.encoder_name },
            class_type: 'AudioEncoderLoader',
            _meta: { title: 'Load Audio Encoder' },
        },
        ':abc': {
            inputs: {
                mode: control.abc_mode,
                audio_encoder: [':encoder', 0],
                audio: [':audio', 0],
            },
            class_type: 'SheetSage2AudioToABC',
            _meta: { title: 'SheetSage2 Audio to ABC' },
        },
    });
    api[control.consumer_node_id].inputs[control.consumer_field] = [
        base + ':abc',
        0,
    ];
};
