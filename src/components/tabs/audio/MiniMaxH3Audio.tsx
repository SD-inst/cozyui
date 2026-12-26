import { Box, useEventCallback } from '@mui/material';
import { useWatch } from 'react-hook-form';
import { AdvancedSettings } from '../../controls/AdvancedSettings';
import { ArrayInput } from '../../controls/ArrayInput';
import { AudioResult } from '../../controls/AudioResult';
import { FileUpload } from '../../controls/FileUpload';
import { GenerateButton } from '../../controls/GenerateButton';
import { GridBottom, GridLeft, GridRight, Layout } from '../../controls/Layout';
import { LoraInput } from '../../controls/LoraInput';
import { ModArrayInput } from '../../controls/ModArrayInput';
import { ModelSelectAutocomplete } from '../../controls/ModelSelectAutocomplete';
import { SamplerSelectInput } from '../../controls/SamplerSelectInput';
import { SchedulerSelectInput } from '../../controls/SchedulerSelectInput';
import { SectionAccordion } from '../../controls/SectionAccordion';
import { SeedInput } from '../../controls/SeedInput';
import { SliderInput } from '../../controls/SliderInput';
import { TextInput } from '../../controls/TextInput';
import { UploadType } from '../../controls/UploadType';

import { Workflow } from '../../../api/graph';
import { getFreeNodeId } from '../../../api/utils';
import { useMiniMaxH3FirstMessageTransform } from '../../../hooks/useMiniMaxH3FirstMessageTransform';
import { useMiniMaxH3RefModHandler } from '../../../hooks/useMiniMaxH3RefModHandler';
import { useTranslate } from '../../../i18n/I18nContext';
import { controlType } from '../../../redux/config';
import { ChatComponent } from '../../chat/ChatComponent';
import {
    h3ModsMediaField,
    type h3AssetFieldsType,
} from '../../chat/h3Assets';
import { type mediaFieldType } from '../../chat/chatAssets';
import { useRegisterHandler } from '../../contexts/TabContext';
import { WFTab } from '../../WFTab';
import { anchorLengthInfo } from '../../controls/MiniMaxH3LatentAnchor';

const miniMaxH3AudioSystemPrompt = () =>
    import('../../chat/prompts/minimaxH3Audio').then(
        (m) => m.miniMaxH3AudioSystemPrompt,
    );

// The chat's attachments, in the order it attaches them, and what each field
// is to the run: one constant feeds both, so the labels the first message
// writes can only name a file the model was given. The audio comes first
// because it is what the run presents and numbers; a mod's cover comes last,
// owning no label of its own.
const audioChatFields: mediaFieldType[] = [
    { name: 'ref_audio', kind: 'audio', itemField: 'audio' },
    h3ModsMediaField,
];
const audioChatAssets: h3AssetFieldsType = {
    mods: 'refmods',
    audios: 'ref_audio',
};

const audioValue = { audio: '' };

const ReferenceAudio = ({ name }: { name: string }) => {
    const handler = useEventCallback(
        (
            api: Workflow,
            value: Array<{ audio: string; skip?: boolean }>,
            control: controlType,
        ) => {
            if (!value || !value.length || !control.node_id) {
                return;
            }

            value.forEach((v, idx) => {
                if (!v.audio || v.skip) {
                    return;
                }
                const audioNodeID = getFreeNodeId(api) + '';
                api[audioNodeID] = {
                    inputs: { audio: v.audio },
                    class_type: 'LoadAudio',
                    _meta: { title: 'Load Audio' },
                };
                api[control.node_id].inputs['ref_audios.ref_audio_' + idx] = [
                    audioNodeID,
                    0,
                ];
            });
        },
    );
    useRegisterHandler({ name, handler });
    return (
        <ArrayInput
            name={name}
            newValue={audioValue}
            keyField='audio'
            max={3}
            receiverFieldName='audio'
            targetFieldName='audio'
        >
            <FileUpload name='audio' label='audio' type={UploadType.AUDIO} />
        </ArrayInput>
    );
};

const LengthControl = () => {
    const tr = useTranslate();
    const length = useWatch({ name: 'length', defaultValue: 10 });
    const info = anchorLengthInfo(length);
    return (
        <SliderInput
            name='length'
            label='length'
            defaultValue={10}
            min={1}
            max={60}
            step={0.1}
            hint={tr('controls.length_info_audio', {
                seconds: (info.frames / 24).toFixed(2),
                audio: info.audioSlots,
            })}
        />
    );
};

const Content = () => {
    const transformFirstMessage = useMiniMaxH3FirstMessageTransform({
        fields: audioChatFields,
        assets: audioChatAssets,
        // The video stream of an audio run is a 32x32 placeholder, so there is
        // no shape to write a caption for.
        lengthDefault: 10,
    });
    const refModHandler = useMiniMaxH3RefModHandler();
    useRegisterHandler({ name: 'refmods', handler: refModHandler });
    return (
        <Layout>
            <GridLeft>
                <SectionAccordion
                    label='controls.references'
                    defaultExpanded
                    sx={{ mb: 3 }}
                >
                    <Box display='flex' flexDirection='column' gap={3}>
                        <ModArrayInput name='refmods' max={8} />
                        <ReferenceAudio name='ref_audio' />
                    </Box>
                </SectionAccordion>
                <TextInput name='prompt' multiline />
                <ChatComponent
                    systemPrompt={miniMaxH3AudioSystemPrompt}
                    mediaFields={audioChatFields}
                    transformFirstMessage={transformFirstMessage}
                />
                <LengthControl />
                <SliderInput name='steps' defaultValue={50} min={1} max={100} />
                <AdvancedSettings>
                    <ModelSelectAutocomplete
                        name='model'
                        type='minimax_h3'
                        component='UNETLoader'
                        field='unet_name'
                        sx={{ mb: 2 }}
                    />
                    <SamplerSelectInput name='sampler' defaultValue='seeds_2' />
                    <SchedulerSelectInput
                        name='scheduler'
                        defaultValue='sgm_uniform'
                    />
                    <SliderInput
                        name='sigma_shift_audio'
                        label='sigma_shift_audio'
                        defaultValue={3}
                        min={0.1}
                        max={20}
                        step={0.1}
                    />
                </AdvancedSettings>
                <LoraInput name='lora' type='minimax_h3' sx={{ mt: 1 }} />
                <SeedInput name='seed' defaultValue={1024} />
            </GridLeft>
            <GridRight>
                <AudioResult />
            </GridRight>
            <GridBottom>
                <GenerateButton />
            </GridBottom>
        </Layout>
    );
};

export const MiniMaxH3AudioTab = (
    <WFTab
        label='MiniMax H3 Audio'
        value='MiniMax H3 Audio'
        group='Audio'
        receivers={[{ name: 'ref_audio', acceptedTypes: ['audio'] }]}
        content={<Content />}
    />
);
