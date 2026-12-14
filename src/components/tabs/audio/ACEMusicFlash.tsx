import { useCallback, useMemo } from 'react';
import { useWatch } from 'react-hook-form';
import { ChatComponent } from '../../chat/ChatComponent';
import { AbcCoverInput } from '../../controls/AbcCoverInput';
import { AdvancedSettings } from '../../controls/AdvancedSettings';
import { AudioResult } from '../../controls/AudioResult';
import { GenerateButton } from '../../controls/GenerateButton';
import { GridBottom, GridLeft, GridRight, Layout } from '../../controls/Layout';
import { LengthInput } from '../../controls/LengthSlider';
import { ModelSelectAutocomplete } from '../../controls/ModelSelectAutocomplete';
import { SamplerSelectInput } from '../../controls/SamplerSelectInput';
import { SchedulerSelectInput } from '../../controls/SchedulerSelectInput';
import { SeedInput } from '../../controls/SeedInput';
import { SliderInput } from '../../controls/SliderInput';
import { TextInput } from '../../controls/TextInput';
import { ToggleInput } from '../../controls/ToggleInput';
import { WFTab } from '../../WFTab';
import { useStructuredPromptReceiver } from '../../../hooks/useStructuredPromptReceiver';
import { useTranslate } from '../../../i18n/I18nContext';
import {
    buildStructuredPrompt,
    parseStructuredPrompt,
} from '../../../utils/structuredPrompt';

const aceMusicFlashGenerationPrompt = () =>
    import('../../chat/prompts/aceMusicFlash').then(
        (m) => m.aceMusicFlashGenerationPrompt,
    );
const aceMusicFlashEditingPrompt = () =>
    import('../../chat/prompts/aceMusicFlash').then(
        (m) => m.aceMusicFlashEditingPrompt,
    );

// The model reads exactly two texts — a caption that says how the song sounds
// and the words it is sung with — and the chat answers with both at once.
// Module level: the identity of the mapping is an effect dependency.
const aceMusicFlashChatSections: [string, string][] = [
    ['caption', 'caption'],
    ['lyrics', 'lyrics'],
];

const defaultCaption = `Warm synth pop with a soft, breathy female lead and a steady danceable groove. Shimmering analog arpeggios and a round bassline carry the verses under clean electric guitar chords; the chorus opens wide with stacked vocal harmonies and punchy modern drums. The bridge drops to voice and piano before the final chorus returns with a soaring synth lead and choir backing. Bright, clean, spacious production, around 104 BPM.`;

const defaultLyrics = `[Intro - Warm Synth Pad, Filtered Kick]

[Verse 1 - Soft Female Vocal, Round Bass, Finger Snaps]
Woke up in a city made of glass
Every window holding yesterday
Coffee on the counter, keys beside the door
A song I used to know, and I don't sing it anymore

[Pre-Chorus - Drums Enter, Light Harmonies]
But the morning pulls me out the door

[Chorus - Full Band, Stacked Female Harmonies, Bright Synths]
Run it back, run it back
Let the morning find us young
We were never really done
(Oh-oh-oh) never really done

[Verse 2 - Male Vocal, Clean Guitar Chords]
Streets are waking, shaking off the rain
Every stranger humming something sweet
I have been here, I will be again
Same bright street, same song beneath my feet

[Chorus - Full Band, Stacked Female and Male Harmonies, Bright Synths]
Run it back, run it back
Let the morning find us young
We were never really done
(Oh-oh-oh) never really done

[Guitar Solo - Twangy Telecaster Lick]

[Bridge - Piano Only, Whispered Vocal]
Nothing lost is ever really gone
It only learns a different kind of song

[Final Chorus - Full Band, Choir Backing, Soaring Synth Lead]
Run it back, run it back
Let the morning find us young
We were never really done
(Oh-oh-oh) never really done

[Outro - Drums Drop Out, Synth Tail]`;

const Content = () => {
    const tr = useTranslate();
    const caption = useWatch({ name: 'caption' });
    const lyrics = useWatch({ name: 'lyrics' });
    const duration = useWatch({ name: 'length' });

    // The lyric is what sizes the song: too many lines and they are rushed or
    // never sung, too few and the gaps fill with instruments. So the request
    // carries the duration the words have to fit into.
    const generationTransform = useCallback(
        (text: string) =>
            buildStructuredPrompt([
                ['duration', duration ? '' + duration : undefined],
                ['instruction', text],
            ]),
        [duration],
    );

    // Editing mode: the first user message is built from the instruction plus
    // the current field values, all in the structured // format.
    const editingTransform = useCallback(
        (text: string) =>
            buildStructuredPrompt([
                ['duration', duration ? '' + duration : undefined],
                ['instruction', text],
                ['caption', caption],
                ['lyrics', lyrics],
            ]),
        [duration, caption, lyrics],
    );

    // Recover the user's instruction from a transformed first message (used by
    // the "new chat" / "edit message" actions).
    const extractInstruction = useCallback(
        (content: string) =>
            parseStructuredPrompt(content)['instruction'] ?? '',
        [],
    );

    const modes = useMemo(
        () => [
            {
                id: 'generation',
                label: tr('controls.chat_mode_generation'),
                systemPrompt: aceMusicFlashGenerationPrompt,
                transformFirstMessage: generationTransform,
                extractText: extractInstruction,
            },
            {
                id: 'editing',
                label: tr('controls.chat_mode_editing'),
                systemPrompt: aceMusicFlashEditingPrompt,
                transformFirstMessage: editingTransform,
                extractText: extractInstruction,
            },
        ],
        [tr, generationTransform, editingTransform, extractInstruction],
    );

    useStructuredPromptReceiver(aceMusicFlashChatSections);

    return (
        <Layout>
            <GridLeft>
                <TextInput
                    name='caption'
                    multiline
                    sx={{ mb: 2 }}
                    defaultValue={defaultCaption}
                />
                <TextInput
                    name='lyrics'
                    multiline
                    sx={{ mb: 2 }}
                    defaultValue={defaultLyrics}
                />
                <AbcCoverInput
                    toggleName='cover'
                    audioName='cover_audio'
                    sx={{ mb: 2 }}
                />
                <ChatComponent
                    modes={modes}
                    defaultMode='generation'
                    promptFieldName='prompt'
                />
                <LengthInput
                    min={30}
                    max={600}
                    step={1}
                    name='length'
                    defaultValue={190}
                    fps={1}
                />
                <SliderInput name='steps' defaultValue={15} min={1} max={100} />
                <AdvancedSettings>
                    <ModelSelectAutocomplete
                        name='model'
                        type='acemusic'
                        component='CheckpointLoaderSimple'
                        field='ckpt_name'
                        previews={false}
                        sx={{ mb: 2 }}
                    />
                    <SamplerSelectInput name='sampler' defaultValue='ab3' />
                    <SchedulerSelectInput
                        name='scheduler'
                        defaultValue='simple'
                    />
                    <SliderInput
                        name='temperature'
                        defaultValue={1}
                        min={0.05}
                        max={2}
                        step={0.01}
                    />
                    <SliderInput
                        name='top_p'
                        defaultValue={0.95}
                        min={0.01}
                        max={1}
                        step={0.01}
                    />
                    <SliderInput
                        name='top_k'
                        defaultValue={100}
                        min={1}
                        max={1000}
                    />
                    <SliderInput
                        name='repetition_penalty'
                        defaultValue={1.2}
                        min={1}
                        max={2}
                        step={0.005}
                    />
                    <SliderInput
                        name='loop_depth'
                        defaultValue={2}
                        min={1}
                        max={20}
                        tooltip='loop_depth'
                    />
                    <ToggleInput
                        name='generate_abc'
                        defaultValue={true}
                        tooltip='generate_abc'
                    />
                </AdvancedSettings>
                <SeedInput name='seed' defaultValue={42} />
            </GridLeft>
            <GridRight>
                <AudioResult loop={false} />
            </GridRight>
            <GridBottom>
                <GenerateButton requiredControls='caption' />
            </GridBottom>
        </Layout>
    );
};

export const ACEMusicFlashTab = (
    <WFTab
        label='ACE Music Flash'
        value='ACE Music Flash'
        group='Music'
        content={<Content />}
    />
);
