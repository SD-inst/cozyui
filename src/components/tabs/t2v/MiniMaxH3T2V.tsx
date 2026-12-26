import { AdvancedSettings } from '../../controls/AdvancedSettings';
import { GenerateButton } from '../../controls/GenerateButton';
import { GridBottom, GridLeft, GridRight, Layout } from '../../controls/Layout';
import { MiniMaxH3LatentUpscale } from '../../controls/MiniMaxH3LatentUpscale';
import { H3SparseAttention } from '../../controls/H3SparseAttention';
import { MiniMaxH3ResolutionSelector } from '../../controls/MiniMaxH3ResolutionSelector';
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
import { VideoImageResult } from '../../controls/VideoImageResult';
import { ModArrayInput } from '../../controls/ModArrayInput';
import { WFTab } from '../../WFTab';
import { useMiniMaxH3PDDHandler } from '../../../hooks/useMiniMaxH3PDDHandler';
import { useMiniMaxH3TurboHandler } from '../../../hooks/useMiniMaxH3TurboHandler';
import { useMiniMaxH3RefModHandler } from '../../../hooks/useMiniMaxH3RefModHandler';
import { useMiniMaxH3FirstMessageTransform } from '../../../hooks/useMiniMaxH3FirstMessageTransform';
import { useRegisterHandler } from '../../contexts/TabContext';
import { ChatComponent } from '../../chat/ChatComponent';
import {
    h3ModsMediaField,
    type h3AssetFieldsType,
} from '../../chat/h3Assets';
import { type mediaFieldType } from '../../chat/chatAssets';
import { useWatch } from 'react-hook-form';

const miniMaxH3T2VSystemPrompt = () =>
    import('../../chat/prompts/minimaxH3T2V').then(
        (m) => m.miniMaxH3T2VSystemPrompt,
    );
const miniMaxH3T2VImageSystemPrompt = () =>
    import('../../chat/prompts/minimaxH3T2VImage').then(
        (m) => m.miniMaxH3T2VImageSystemPrompt,
    );

// The chat's attachments, in the order it attaches them, and what each field
// is to the run: one constant feeds both, so the labels the first message
// writes can only name a file the model was given.
const t2vChatFields: mediaFieldType[] = [h3ModsMediaField];
const t2vChatAssets: h3AssetFieldsType = { mods: h3ModsMediaField.name };

const Content = () => {
    const turboHandler = useMiniMaxH3TurboHandler();
    const pddHandler = useMiniMaxH3PDDHandler();
    const transformFirstMessage = useMiniMaxH3FirstMessageTransform({
        fields: t2vChatFields,
        assets: t2vChatAssets,
        aspectField: 'aspect_ratio',
    });
    const length = useWatch({ name: 'length', defaultValue: 5 });
    const systemPrompt =
        length === 0 ? miniMaxH3T2VImageSystemPrompt : miniMaxH3T2VSystemPrompt;
    useRegisterHandler({ name: 'turbo', handler: turboHandler });
    useRegisterHandler({ name: 'pdd', handler: pddHandler });
    const refModHandler = useMiniMaxH3RefModHandler();
    useRegisterHandler({ name: 'refmods', handler: refModHandler });

    return (
        <Layout>
            <GridLeft>
                <TextInput name='prompt' multiline />
                <ModArrayInput name='refmods' max={8} />
                <ChatComponent
                    systemPrompt={systemPrompt}
                    transformFirstMessage={transformFirstMessage}
                    mediaFields={t2vChatFields}
                    sx={{ mt: 2 }}
                />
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

export const MiniMaxH3T2VTab = (
    <WFTab
        label='MiniMax H3'
        value='MiniMax H3 T2V'
        group='T2V'
        content={<Content />}
    />
);
