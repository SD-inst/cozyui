import { useEventCallback } from '@mui/material';
import { AdvancedSettings } from '../../controls/AdvancedSettings';
import { FileUpload } from '../../controls/FileUpload';
import { GenerateButton } from '../../controls/GenerateButton';
import { GridBottom, GridLeft, GridRight, Layout } from '../../controls/Layout';
import { MiniMaxH3LatentUpscale } from '../../controls/MiniMaxH3LatentUpscale';
import { H3SparseAttention } from '../../controls/H3SparseAttention';
import { MiniMaxH3CustomResolution } from '../../controls/MiniMaxH3CustomResolution';
import { MiniMaxH3ResolutionSelector } from '../../controls/MiniMaxH3ResolutionSelector';
import { UseResolutionButton } from '../../controls/UseResolutionButton';
import { MiniMaxH3Steps } from '../../controls/MiniMaxH3Steps';
import { TurboPDDToggle } from '../../controls/TurboPDDToggle';
import { VideoInterpolationSlider } from '../../controls/VideoInterpolationSlider';
import { MiniMaxH3SpectrumControls } from '../../controls/MiniMaxH3SpectrumControls';
import { MiniMaxH3AudioRefiner } from '../../controls/MiniMaxH3AudioRefiner';
import { MiniMaxH3DeSmear } from '../../controls/MiniMaxH3DeSmear';
import { MiniMaxH3SigmaShiftControls } from '../../controls/MiniMaxH3SigmaShiftControls';
import { ModelSelectAutocomplete } from '../../controls/ModelSelectAutocomplete';
import { LoraInput } from '../../controls/LoraInput';
import { SamplerSelectInput } from '../../controls/SamplerSelectInput';
import { SchedulerSelectInput } from '../../controls/SchedulerSelectInput';
import { SeedInput } from '../../controls/SeedInput';
import { SliderInput } from '../../controls/SliderInput';
import { TextInput } from '../../controls/TextInput';
import { MiniMaxH3ImageOverride } from '../../controls/MiniMaxH3ImageOverride';
import { TurboLoraSelect } from '../../controls/TurboLoraSelect';
import { UploadType } from '../../controls/UploadType';
import { VideoImageResult } from '../../controls/VideoImageResult';
import { WFTab } from '../../WFTab';
import { Workflow } from '../../../api/graph';
import { controlType } from '../../../redux/config';
import { useMiniMaxH3PDDHandler } from '../../../hooks/useMiniMaxH3PDDHandler';
import { useMiniMaxH3TurboHandler } from '../../../hooks/useMiniMaxH3TurboHandler';
import { useMiniMaxH3RefModHandler } from '../../../hooks/useMiniMaxH3RefModHandler';
import { ModArrayInput } from '../../controls/ModArrayInput';
import { useMiniMaxH3FirstMessageTransform } from '../../../hooks/useMiniMaxH3FirstMessageTransform';
import { useRegisterHandler } from '../../contexts/TabContext';
import { ChatComponent } from '../../chat/ChatComponent';
import {
    h3ModsMediaField,
    type h3AssetFieldsType,
} from '../../chat/h3Assets';
import { type mediaFieldType } from '../../chat/chatAssets';
import { useWatch } from 'react-hook-form';

// The chat's attachments, in the order it attaches them, and what each field
// is to the run: one constant feeds both, so the labels the first message
// writes can only name a file the model was given. The keyframes lead, because
// the run presents them as its first pictures.
const i2vChatFields: mediaFieldType[] = [
    { name: 'first_frame', kind: 'image' },
    { name: 'last_frame', kind: 'image' },
    h3ModsMediaField,
];
const i2vChatAssets: h3AssetFieldsType = {
    firstFrame: 'first_frame',
    lastFrame: 'last_frame',
    mods: h3ModsMediaField.name,
};

const miniMaxH3I2VSystemPrompt = () =>
    import('../../chat/prompts/minimaxH3I2V').then(
        (m) => m.miniMaxH3I2VSystemPrompt,
    );
const miniMaxH3I2VImageSystemPrompt = () =>
    import('../../chat/prompts/minimaxH3I2VImage').then(
        (m) => m.miniMaxH3I2VImageSystemPrompt,
    );

const ImageFrameInput = ({ name }: { name: string }) => {
    const handler = useEventCallback(
        (api: Workflow, value: string, control: controlType) => {
            if (!value) {
                return;
            }
            const imageNodeId = control.image_node_id;
            api[imageNodeId] = {
                inputs: { image: value },
                class_type: 'LoadImage',
                _meta: { title: 'Load Image' },
            };
            if (control.scale_node_id) {
                api[control.scale_node_id].inputs.image = [imageNodeId, 0];
                api[control.node_id].inputs[control.field] = [
                    control.scale_node_id,
                    0,
                ];
            } else {
                api[control.node_id].inputs[control.field] = [imageNodeId, 0];
            }
        },
    );
    useRegisterHandler({ name, handler });
    return (
        <FileUpload
            name={name}
            type={UploadType.IMAGE}
            extraActions={<UseResolutionButton name={name} />}
        />
    );
};

const Content = () => {
    const turboHandler = useMiniMaxH3TurboHandler();
    const pddHandler = useMiniMaxH3PDDHandler();
    const transformFirstMessage = useMiniMaxH3FirstMessageTransform({
        fields: i2vChatFields,
        assets: i2vChatAssets,
        aspectField: 'aspect_ratio',
    });
    const length = useWatch({ name: 'length', defaultValue: 5 });
    const customResolutionEnabled = useWatch({
        name: 'custom_resolution.enabled',
        defaultValue: false,
    });
    const systemPrompt =
        length === 0 ? miniMaxH3I2VImageSystemPrompt : miniMaxH3I2VSystemPrompt;
    useRegisterHandler({ name: 'turbo', handler: turboHandler });
    useRegisterHandler({ name: 'pdd', handler: pddHandler });
    const refModHandler = useMiniMaxH3RefModHandler();
    useRegisterHandler({ name: 'refmods', handler: refModHandler });
    return (
        <Layout>
            <GridLeft>
                <ImageFrameInput name='first_frame' />
                <ImageFrameInput name='last_frame' />
                <ModArrayInput name='refmods' max={8} />
                <TextInput name='prompt' multiline sx={{ mt: 2 }} />
                <ChatComponent
                    systemPrompt={systemPrompt}
                    mediaFields={i2vChatFields}
                    transformFirstMessage={transformFirstMessage}
                />
                <MiniMaxH3CustomResolution />
                {!customResolutionEnabled && (
                    <>
                        <MiniMaxH3ResolutionSelector
                            name='aspect_ratio'
                            defaultValue='16:9 (Widescreen)'
                        />
                        <SliderInput
                            name='megapixels'
                            label='size_mp'
                            defaultValue={0.4}
                            min={0.1}
                            max={2}
                            step={0.01}
                        />
                    </>
                )}
                <SliderInput
                    name='length'
                    label='length'
                    defaultValue={5}
                    min={0}
                    max={30}
                    step={0.1}
                />
                <MiniMaxH3Steps />
                <TurboPDDToggle />
                <MiniMaxH3LatentUpscale />
                <AdvancedSettings>
                    <ModelSelectAutocomplete
                        name='model'
                        type='minimax_h3'
                        component='UNETLoader'
                        field='unet_name'
                        sx={{ mb: 2 }}
                    />
                    <ModelSelectAutocomplete
                        name='video_vae'
                        type='minimax_h3_vae'
                        component='VAELoader'
                        field='vae_name'
                        previews={false}
                        sx={{ mb: 2 }}
                    />
                    <SamplerSelectInput name='sampler' defaultValue='er_sde' />
                    <SchedulerSelectInput
                        name='scheduler'
                        defaultValue='sgm_uniform'
                    />
                    <MiniMaxH3SigmaShiftControls />
                    <H3SparseAttention />
                    <MiniMaxH3SpectrumControls />
                    <MiniMaxH3AudioRefiner />
                    <MiniMaxH3DeSmear />
                    <VideoInterpolationSlider />
                    <TurboLoraSelect bypass />
                </AdvancedSettings>
                <LoraInput name='lora' type='minimax_h3' sx={{ mt: 1 }} />
                <SeedInput name='seed' defaultValue={1024} />
                <MiniMaxH3ImageOverride imageThreshold={0} />
            </GridLeft>
            <GridRight>
                <VideoImageResult
                    imageThreshold={0}
                    imagePreviewMaxFrames={1}
                    rate_override={4}
                />
            </GridRight>
            <GridBottom>
                <GenerateButton />
            </GridBottom>
        </Layout>
    );
};

export const MiniMaxH3I2VTab = (
    <WFTab
        label='MiniMax H3'
        value='MiniMax H3 I2V'
        group='I2V'
        receivers={[
            { name: 'first_frame', acceptedTypes: ['images'] },
            { name: 'last_frame', acceptedTypes: ['images'] },
        ]}
        content={<Content />}
    />
);
