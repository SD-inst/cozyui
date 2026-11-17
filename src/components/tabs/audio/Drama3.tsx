import { Typography, useEventCallback } from '@mui/material';
import { Workflow } from '../../../api/graph';
import { insertGraph } from '../../../api/utils';
import { useDrama3FirstMessageTransform } from '../../../hooks/useDrama3FirstMessageTransform';
import { useTranslate } from '../../../i18n/I18nContext';
import { controlType } from '../../../redux/config';
import { DRAMA3_MAX_VOICES, drama3Cast } from '../../../utils/drama3';
import { ChatComponent } from '../../chat/ChatComponent';
import { useRegisterHandler } from '../../contexts/TabContext';
import { ArrayInput } from '../../controls/ArrayInput';
import { AudioResult } from '../../controls/AudioResult';
import { FileUpload } from '../../controls/FileUpload';
import { GenerateButton } from '../../controls/GenerateButton';
import { GridBottom, GridLeft, GridRight, Layout } from '../../controls/Layout';
import { SectionAccordion } from '../../controls/SectionAccordion';
import { SeedInput } from '../../controls/SeedInput';
import { SelectInput } from '../../controls/SelectInput';
import { SliderInput } from '../../controls/SliderInput';
import { TextInput } from '../../controls/TextInput';
import { UploadType } from '../../controls/UploadType';
import { WFTab } from '../../WFTab';

const drama3SystemPrompt = () =>
    import('../../chat/prompts/drama3').then((m) => m.drama3SystemPrompt);

const speakerValue = { audio: '', character: '' };

// One voice per ArrayInput entry: the clip goes through the trimmer and gets
// transcribed by Qwen3-ASR, because Encode Voice wants the clip and the exact
// words it says. The slot the voice lands in is the entry position, which is
// also the `<|speaker:N|>` number the text tags its lines with — see
// src/utils/drama3.ts. An entry with a name and no clip is cast but not wired:
// the model voices that speaker itself.
const SpeakersHandler = ({ name }: { name: string }) => {
    const handler = useEventCallback(
        (api: Workflow, value: unknown, control: controlType) => {
            if (
                !control.tts_node_id ||
                !control.codec_node_id ||
                !control.asr_node_id
            ) {
                return;
            }
            for (const entry of drama3Cast(value)) {
                if (!entry.audio) {
                    continue;
                }
                const base = insertGraph(api, {
                    ':load': {
                        inputs: {
                            audio: entry.audio,
                            trim: true,
                            length: '20 s',
                        },
                        class_type: 'Drama3LoadReferenceAudio',
                        _meta: { title: 'Load Reference Audio' },
                    },
                    ':asr': {
                        inputs: {
                            language: 'auto',
                            context: '',
                            max_new_tokens: 4096,
                            model: [control.asr_node_id, 0],
                            audio: [':load', 0],
                        },
                        class_type: 'Qwen3ASRTranscribe',
                        _meta: { title: 'Qwen3-ASR Transcribe' },
                    },
                    ':encode': {
                        inputs: {
                            transcript: [':asr', 0],
                            codec: [control.codec_node_id, 0],
                            audio: [':load', 0],
                        },
                        class_type: 'Drama3EncodeVoice',
                        _meta: { title: 'Drama 3 Encode Voice' },
                    },
                });
                api[control.tts_node_id].inputs['voices.voice' + entry.index] =
                    [base + ':encode', 0];
            }
        },
    );
    useRegisterHandler({ name, handler });
    return null;
};

const Content = () => {
    const tr = useTranslate();
    const transformFirstMessage = useDrama3FirstMessageTransform();
    return (
        <Layout>
            <GridLeft>
                <SectionAccordion
                    label='controls.speakers'
                    defaultExpanded
                    sx={{ mb: 2 }}
                >
                    <ArrayInput
                        name='speakers'
                        keyField='audio'
                        newValue={speakerValue}
                        min={0}
                        max={DRAMA3_MAX_VOICES}
                        hideChatToggle
                        hideHeading
                    >
                        <FileUpload
                            name='audio'
                            label='reference_audio'
                            type={UploadType.AUDIO}
                        />
                        <TextInput name='character' label='character_name' />
                    </ArrayInput>
                    <Typography variant='caption' color='text.secondary'>
                        {tr('controls.drama3_numbering')}
                    </Typography>
                </SectionAccordion>
                <TextInput name='prompt' multiline sx={{ mb: 2 }} />
                <ChatComponent
                    systemPrompt={drama3SystemPrompt}
                    transformFirstMessage={transformFirstMessage}
                />
                <SliderInput
                    name='voice_guidance'
                    min={0}
                    max={3}
                    step={0.1}
                    defaultValue={1}
                    tooltip={tr('controls.voice_guidance_tooltip')}
                />
                <SelectInput
                    name='speaker_mode'
                    defaultValue='together'
                    choices={[
                        {
                            text: tr('controls.drama3_mode_line'),
                            value: 'one take per line',
                        },
                        {
                            text: tr('controls.drama3_mode_line_before'),
                            value: 'one take per line, hearing the line before',
                        },
                        {
                            text: tr('controls.drama3_mode_speaker'),
                            value: 'one take per speaker',
                        },
                        {
                            text: tr('controls.drama3_mode_together'),
                            value: 'together',
                        },
                    ]}
                />
                <SeedInput name='seed' defaultValue={1024} />
                <SpeakersHandler name='speakers' />
            </GridLeft>
            <GridRight>
                <AudioResult loop={false} />
            </GridRight>
            <GridBottom>
                <GenerateButton requiredControls={['prompt']} />
            </GridBottom>
        </Layout>
    );
};

export const Drama3Tab = (
    <WFTab label='Drama3' value='Drama3' group='TTS' content={<Content />} />
);
