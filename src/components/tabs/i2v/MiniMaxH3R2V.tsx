import { Box, Typography, useEventCallback } from '@mui/material';
import { useController, useWatch } from 'react-hook-form';
import { AdvancedSettings } from '../../controls/AdvancedSettings';
import { ArrayInput } from '../../controls/ArrayInput';
import { FileUpload } from '../../controls/FileUpload';
import { GenerateButton } from '../../controls/GenerateButton';
import { GridBottom, GridLeft, GridRight, Layout } from '../../controls/Layout';
import { LengthInput } from '../../controls/LengthSlider';
import { MiniMaxH3LatentUpscale } from '../../controls/MiniMaxH3LatentUpscale';
import { H3SparseAttention } from '../../controls/H3SparseAttention';
import { MiniMaxH3ResolutionSelector } from '../../controls/MiniMaxH3ResolutionSelector';
import { MiniMaxH3Steps } from '../../controls/MiniMaxH3Steps';
import { TurboPDDToggle } from '../../controls/TurboPDDToggle';
import { MiniMaxH3SpectrumControls } from '../../controls/MiniMaxH3SpectrumControls';
import { MiniMaxH3AudioRefiner } from '../../controls/MiniMaxH3AudioRefiner';
import { MiniMaxH3SigmaShiftControls } from '../../controls/MiniMaxH3SigmaShiftControls';
import { SectionAccordion } from '../../controls/SectionAccordion';
import { VideoInterpolationSlider } from '../../controls/VideoInterpolationSlider';

import { Workflow } from '../../../api/graph';
import { getFreeNodeId, insertGraph } from '../../../api/utils';
import { useMiniMaxH3FirstMessageTransform } from '../../../hooks/useMiniMaxH3FirstMessageTransform';
import { useMiniMaxH3PDDHandler } from '../../../hooks/useMiniMaxH3PDDHandler';
import { useMiniMaxH3TurboHandler } from '../../../hooks/useMiniMaxH3TurboHandler';
import { useMiniMaxH3RefModHandler } from '../../../hooks/useMiniMaxH3RefModHandler';
import { ModArrayInput } from '../../controls/ModArrayInput';
import { useTranslate } from '../../../i18n/I18nContext';
import { controlType } from '../../../redux/config';
import { ChatComponent } from '../../chat/ChatComponent';
import { useRegisterHandler } from '../../contexts/TabContext';
import { LoraInput } from '../../controls/LoraInput';
import { keyframeHandler } from '../../controls/MiniMaxH3KeyframeHandler';
import {
    applyReferenceWiring,
    keepsReference,
} from '../../controls/MiniMaxH3ReferenceWiring';
import {
    anchorFitFrames,
    anchorLayoutFor,
    anchorLengthInfo,
} from '../../controls/MiniMaxH3LatentAnchor';
import { ModelSelectAutocomplete } from '../../controls/ModelSelectAutocomplete';
import { SamplerSelectInput } from '../../controls/SamplerSelectInput';
import { SchedulerSelectInput } from '../../controls/SchedulerSelectInput';
import { SeedInput } from '../../controls/SeedInput';
import { SelectInput } from '../../controls/SelectInput';
import { SliderInput } from '../../controls/SliderInput';
import { TextInput } from '../../controls/TextInput';
import { ToggleInput } from '../../controls/ToggleInput';
import { ToggleInputBase } from '../../controls/ToggleInputBase';
import { MiniMaxH3ImageOverride } from '../../controls/MiniMaxH3ImageOverride';
import { TurboLoraSelect } from '../../controls/TurboLoraSelect';
import { UploadType } from '../../controls/UploadType';
import { VideoImageResult } from '../../controls/VideoImageResult';
import { WFTab } from '../../WFTab';

import { useFormContext } from 'react-hook-form';

const miniMaxH3R2VSystemPrompt = () =>
    import('../../chat/prompts/minimaxH3R2V').then(
        (m) => m.miniMaxH3R2VSystemPrompt,
    );
const miniMaxH3R2VImageSystemPrompt = () =>
    import('../../chat/prompts/minimaxH3R2VImage').then(
        (m) => m.miniMaxH3R2VImageSystemPrompt,
    );

const imageValue = {
    image: '',
    keyframe: false,
    latent: false,
    reference: false,
    keyframe_frame: 0,
};
const audioValue = { audio: '' };
const videoValue = {
    video: '',
    no_audio: false,
    trim: 22,
    last: false,
    keyframe: false,
    latent: false,
    reference: false,
    keyframe_frame: 0,
};

const KeyframeControl = ({
    name,
    video = false,
}: {
    name: string;
    video?: boolean;
}) => {
    const tr = useTranslate();
    const frameName = name.replace(/\.keyframe$/, '.keyframe_frame');
    const latentName = name.replace(/\.keyframe$/, '.latent');
    const trimName = name.replace(/\.keyframe$/, '.trim');
    const enabled = useWatch({ name, defaultValue: false });
    const latent = useWatch({ name: latentName, defaultValue: false });
    const frame = useWatch({ name: frameName, defaultValue: 0 });
    const trim = useWatch({ name: trimName, defaultValue: 0 });
    const length = useWatch({ name: 'length', defaultValue: 5 });
    const layout =
        video && (enabled || latent)
            ? anchorLayoutFor(length, frame, trim)
            : null;
    return (
        <Box>
            <Box display='flex' flexWrap='wrap' gap={4}>
                <ToggleInput name={name} label='keyframe' defaultValue={false} />
                <ToggleInput
                    name={latentName}
                    label='latent'
                    defaultValue={false}
                />
            </Box>
            {(enabled || latent) && (
                <LengthInput
                    name={frameName}
                    label='keyframe_position'
                    min={0}
                    max={735}
                    step={video ? 17 : 1}
                    fps={24}
                    defaultValue={0}
                />
            )}
            {layout && (
                <Typography variant='caption' color='text.secondary'>
                    {latent
                        ? tr('controls.anchor_frozen', {
                              start: layout.frozenStart,
                              end: layout.frozenEnd,
                          })
                        : tr('controls.anchor_covered', {
                              start: layout.guideStart,
                              end: layout.guideEnd,
                          })}
                </Typography>
            )}
        </Box>
    );
};

/**
 * Per-row reference toggle. It reads as off while the row anchors something,
 * because the guide or the latent anchor already shows the model the clip —
 * see `keepsReference`. With nothing anchored the row can only be a reference,
 * so the switch shows on and is locked: skipping the row is how it stops being
 * used at all.
 */
const ReferenceControl = ({ name }: { name: string }) => {
    const { setValue } = useFormContext();
    const keyframe = useWatch({
        name: name.replace(/\.reference$/, '.keyframe'),
        defaultValue: false,
    });
    const latent = useWatch({
        name: name.replace(/\.reference$/, '.latent'),
        defaultValue: false,
    });
    const reference = useWatch({ name, defaultValue: false });
    return (
        <ToggleInputBase
            name={name}
            label='reference'
            tooltip='reference'
            value={keepsReference({ keyframe, latent, reference })}
            disabled={!keyframe && !latent}
            onChange={(_, checked) => setValue(name, checked)}
        />
    );
};

const LengthControl = () => {
    const tr = useTranslate();
    const length = useWatch({ name: 'length', defaultValue: 5 });
    const info = anchorLengthInfo(length);
    return (
        <SliderInput
            name='length'
            label='length'
            defaultValue={5}
            min={0}
            max={30}
            step={0.1}
            hint={tr('controls.length_info', {
                frames: info.frames,
                slots: info.slots,
                audio: info.audioSlots,
            })}
        />
    );
};

const ReferenceImages = ({ name }: { name: string }) => {
    const { getValues } = useFormContext();

    const handler = useEventCallback(
        (
            api: Workflow,
            value: Array<{
                image: string;
                skip?: boolean;
                latent?: boolean;
            }>,
            control: controlType,
        ) => {
            if (!value || !value.length || !control.node_id) {
                return;
            }

            const scaleMode = getValues('ref_image_size') === 'scale';

            value.forEach((v, idx) => {
                // Skipped items keep their original slot index (the reference
                // node leaves that slot unassigned), which keeps the keyframe
                // collector aligned with the outputs that were actually built.
                if (!v.image || v.skip) {
                    return;
                }
                const imageNodeID = getFreeNodeId(api) + '';
                api[imageNodeID] = {
                    inputs: { image: v.image },
                    class_type: 'LoadImage',
                    _meta: { title: 'Load Image' },
                };

                let outputId = imageNodeID;
                let outputIdx = 0;

                // Reference scaling is a knob for reference pixels. A row that
                // is frozen into the sampler latent has to reach the anchor
                // chain at its natural size: the anchor scales the clip to the
                // video canvas itself, and ImageScaleToTotalPixels rounds to
                // multiples of 32 — which moves the aspect — so an extra
                // resample before that lands on the canvas as a crop, and the
                // frozen frames stop lining up with the generated ones.
                if (scaleMode && !v.latent) {
                    const scaleGraph = {
                        ':scale_mpx': {
                            inputs: { value: getValues('ref_megapixels') || 1 },
                            class_type: 'PrimitiveFloat',
                            _meta: { title: 'Reference scaling mpx' },
                        },
                        ':scale': {
                            inputs: {
                                upscale_method: 'lanczos',
                                megapixels: [':scale_mpx', 0],
                                resolution_steps: 32,
                                image: [imageNodeID, 0],
                            },
                            class_type: 'ImageScaleToTotalPixels',
                            _meta: { title: 'Scale Image to Total Pixels' },
                        },
                        ':size': {
                            inputs: {
                                image: [imageNodeID, 0],
                            },
                            class_type: 'GetImageSize',
                            _meta: { title: 'Get Image Size' },
                        },
                        ':math': {
                            inputs: {
                                expression: 'a * b / 1024 / 1024 > c',
                                'values.a': [':size', 0],
                                'values.b': [':size', 1],
                                'values.c': [':scale_mpx', 0],
                            },
                            class_type: 'ComfyMathExpression',
                            _meta: { title: 'Math Expression' },
                        },
                        ':switch': {
                            inputs: {
                                switch: [':math', 2],
                                on_false: [imageNodeID, 0],
                                on_true: [':scale', 0],
                            },
                            class_type: 'ComfySwitchNode',
                            _meta: { title: 'If/Else Switch' },
                        },
                    };

                    const baseId = insertGraph(api, scaleGraph);
                    outputId = baseId + ':switch';
                    outputIdx = 0;
                }

                api[control.node_id].inputs['ref_images.ref_image_' + idx] = [
                    outputId,
                    outputIdx,
                ];
            });
        },
    );
    useRegisterHandler({ name, handler });
    return (
        <ArrayInput
            name={name}
            newValue={imageValue}
            max={9}
            receiverFieldName='image'
            targetFieldName='image'
        >
            <FileUpload name='image' label='image' type={UploadType.IMAGE} />
            <KeyframeControl name='keyframe' />
            <ReferenceControl name='reference' />
        </ArrayInput>
    );
};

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

const ReferenceVideos = ({ name }: { name: string }) => {
    const { getValues } = useFormContext();

    const handler = useEventCallback(
        (
            api: Workflow,
            value: Array<{
                video: string;
                no_audio: boolean;
                trim: number;
                last: boolean;
                skip?: boolean;
                latent?: boolean;
            }>,
            control: controlType,
        ) => {
            if (!control.node_id) {
                return;
            }

            const scaleMode = getValues('ref_image_size') === 'scale';

            (value || []).forEach((v, idx) => {
                if (!v.video || v.skip) {
                    return;
                }

                const resampleGraph = {
                    ':video': {
                        inputs: {
                            file: '',
                            'video-preview': '',
                        },
                        class_type: 'LoadVideo',
                        _meta: { title: 'Load Video' },
                    },
                    ':components': {
                        inputs: {
                            video: [':video', 0],
                        },
                        class_type: 'GetVideoComponents',
                        _meta: { title: 'Get Video Components' },
                    },
                    ':math': {
                        inputs: {
                            expression: 'a != 24',
                            'values.a': [':components', 2],
                        },
                        class_type: 'ComfyMathExpression',
                        _meta: { title: 'Math Expression' },
                    },
                    ':resample': {
                        inputs: {
                            ckpt_name: 'rife_v4.26.safetensors',
                            fps_in: [':components', 2],
                            fps_out: 24,
                            scale_factor: 1,
                            ensemble: true,
                            linearize: false,
                            lf_guardrail: false,
                            lf_sigma: 13,
                            source_pair_match: false,
                            match_a_cap: 0.02,
                            match_b_cap: 0.00784313725490196,
                            edge_band_lock: false,
                            tau_low: 0.0058823529411764705,
                            tau_high: 0.023529411764705882,
                            band_radius: 4,
                            band_soft_sigma: 2,
                            clear_cache_after_n_frames: 0,
                            frames: [':components', 0],
                        },
                        class_type: 'RIFE_FPS_Resample',
                        _meta: { title: 'RIFE VFI FPS Resample' },
                    },
                    ':switch': {
                        inputs: {
                            switch: [':math', 2],
                            on_false: [':components', 0],
                            on_true: [':resample', 0],
                        },
                        class_type: 'ComfySwitchNode',
                        _meta: { title: 'If/Else Switch' },
                    },
                };

                const baseID = insertGraph(api, resampleGraph);

                const videoNodeID = baseID + ':video';
                const componentsNodeID = baseID + ':components';
                const resampleSwitchNodeID = baseID + ':switch';

                api[videoNodeID].inputs.file = v.video;

                // The anchor fit chain works on a 17m+5 clip, and a flush
                // region freezes every frame of it — there is no junk cut to
                // hide a shortfall. Cutting the row to the raw slider value
                // instead would leave the fit chain short of frames and it
                // would repeat the first frame to fill the gap: a held frame
                // and a hole of silence exactly where the generated middle
                // meets the anchor. So the row is cut to the same length the
                // plan asks the fit chain for, which is also what the hint
                // shows.
                const trimFrames = v.trim > 0 ? anchorFitFrames(v.trim) : 0;

                let frameSourceId = resampleSwitchNodeID;
                if (trimFrames > 0) {
                    const trimBaseId = insertGraph(api, {
                        ':trim': {
                            inputs: {
                                batch_index: v.last ? -trimFrames : 0,
                                length: trimFrames,
                                image: [resampleSwitchNodeID, 0],
                            },
                            class_type: 'ImageFromBatch',
                            _meta: { title: 'Trim Video' },
                        },
                    });
                    frameSourceId = trimBaseId + ':trim';
                }

                let outputId = frameSourceId;
                let outputIdx = 0;

                // Same rule as the image rows: an anchored clip is carried at
                // its natural size, because the anchor chain scales it to the
                // canvas and a resample before that lands as a crop.
                if (scaleMode && !v.latent) {
                    const scaleGraph = {
                        ':scale_mpx': {
                            inputs: { value: getValues('ref_megapixels') || 1 },
                            class_type: 'PrimitiveFloat',
                            _meta: { title: 'Reference scaling mpx' },
                        },
                        ':size': {
                            inputs: { image: [componentsNodeID, 0] },
                            class_type: 'GetImageSize',
                            _meta: { title: 'Get Image Size' },
                        },
                        ':scale': {
                            inputs: {
                                upscale_method: 'lanczos',
                                megapixels: [':scale_mpx', 0],
                                resolution_steps: 32,
                                image: [frameSourceId, 0],
                            },
                            class_type: 'ImageScaleToTotalPixels',
                            _meta: { title: 'Scale Image to Total Pixels' },
                        },
                        ':math': {
                            inputs: {
                                expression: 'a * b / 1024 / 1024 > c',
                                'values.a': [':size', 0],
                                'values.b': [':size', 1],
                                'values.c': [':scale_mpx', 0],
                            },
                            class_type: 'ComfyMathExpression',
                            _meta: { title: 'Math Expression' },
                        },
                        ':switch': {
                            inputs: {
                                switch: [':math', 2],
                                on_false: [frameSourceId, 0],
                                on_true: [':scale', 0],
                            },
                            class_type: 'ComfySwitchNode',
                            _meta: { title: 'If/Else Switch' },
                        },
                    };

                    const scaleBaseId = insertGraph(api, scaleGraph);
                    outputId = scaleBaseId + ':switch';
                    outputIdx = 0;
                }

                api[control.node_id].inputs['ref_videos.ref_video_' + idx] = [
                    outputId,
                    outputIdx,
                ];
                if (!v.no_audio) {
                    let audioSourceId = componentsNodeID;
                    let audioSourceIdx = 1;
                    if (trimFrames > 0) {
                        const trimSeconds = trimFrames / 24;
                        const audioTrimBaseId = insertGraph(api, {
                            ':trim_audio': {
                                inputs: {
                                    start_index: v.last ? -trimSeconds : 0,
                                    duration: trimSeconds,
                                    audio: [componentsNodeID, 1],
                                },
                                class_type: 'TrimAudioDuration',
                                _meta: { title: 'Trim Audio' },
                            },
                        });
                        audioSourceId = audioTrimBaseId + ':trim_audio';
                        audioSourceIdx = 0;
                    }
                    api[control.node_id].inputs[
                        'ref_video_audios.ref_video_audio_' + idx
                    ] = [audioSourceId, audioSourceIdx];
                }
            });

            keyframeHandler(
                api,
                getValues('ref_images') || [],
                getValues('ref_videos') || [],
                control,
                { length: getValues('length') },
            );
        },
    );
    useRegisterHandler({ name, handler });
    return (
        <ArrayInput
            name={name}
            newValue={videoValue}
            keyField='video'
            max={3}
            receiverFieldName='video'
            targetFieldName='video'
        >
            <FileUpload name='video' label='video' type={UploadType.VIDEO} />
            <ToggleInput name='no_audio' label='no_audio' />
            <Box display='flex' flexWrap='wrap' alignItems='center' gap={4}>
                <LengthInput
                    name='trim'
                    label='ref_video_trim'
                    // Every value on this ladder is a length the VAE can freeze
                    // as it is (17m+5 frames), so the number here is the number
                    // of frames the anchor holds — and the number to cut when
                    // joining the clips.
                    min={22}
                    max={720}
                    fps={24}
                    defaultValue={22}
                    step={17}
                    sx={{ minWidth: 200, flex: 1 }}
                />
                <ToggleInput
                    name='last'
                    label='ref_video_last'
                    sx={{ mt: 1 }}
                />
            </Box>
            <KeyframeControl name='keyframe' video />
            <ReferenceControl name='reference' />
        </ArrayInput>
    );
};

const ReferenceScaling = ({ name }: { name: string }) => {
    const tr = useTranslate();
    const mode = useWatch({ name, defaultValue: 'scale' });

    const handler = useEventCallback(
        (api: Workflow, value: string, control: controlType) => {
            if (!control.node_id) {
                return;
            }
            const normalizedValue = value === 'scale' ? 'max' : value;
            api[control.node_id].inputs[control.field] = normalizedValue;
        },
    );
    useRegisterHandler({ name, handler });

    const isScale = mode === 'scale';

    return (
        <Box
            sx={{
                mt: 2,
                display: 'flex',
                flexDirection: { xs: 'column', md: 'row' },
                gap: 3,
                alignItems: 'stretch',
            }}
        >
            <Box sx={{ flex: 1 }}>
                <SelectInput
                    name={name}
                    label='ref_image_size'
                    choices={[
                        { text: tr('controls.scale_match'), value: 'match' },
                        { text: tr('controls.scale_scale'), value: 'scale' },
                        { text: tr('controls.scale_max'), value: 'max' },
                    ]}
                    defaultValue='scale'
                    sx={{ width: '100% !important' }}
                />
            </Box>
            <Box sx={{ flex: 1, display: isScale ? 'block' : 'none' }}>
                <SliderInput
                    name='ref_megapixels'
                    label='ref_megapixels'
                    defaultValue={0.8}
                    min={0.1}
                    max={2}
                    step={0.1}
                />
            </Box>
        </Box>
    );
};

/**
 * Last pass of the generation: drops the reference wiring of the rows that only
 * anchor. It carries the highest control order on purpose — both sampling passes
 * dig the anchor source out of the conditioning node reference inputs, so this
 * may only run once they are done, or the anchors would lose their source.
 */
const ReferenceWiring = () => {
    const { getValues } = useFormContext();
    // No UI: the control exists so the generation loop calls the handler, and
    // that only happens when the form holds a value for it.
    useController({ name: 'reference_wiring', defaultValue: true });
    const handler = useEventCallback(
        (api: Workflow, _value: unknown, control: controlType) => {
            applyReferenceWiring(
                api,
                control,
                getValues('ref_images') || [],
                getValues('ref_videos') || [],
            );
        },
    );
    useRegisterHandler({ name: 'reference_wiring', handler });
    return null;
};

const Content = () => {
    const turboHandler = useMiniMaxH3TurboHandler();
    const pddHandler = useMiniMaxH3PDDHandler();
    const transformFirstMessage = useMiniMaxH3FirstMessageTransform();
    const length = useWatch({ name: 'length', defaultValue: 5 });
    const systemPrompt =
        length === 0 ? miniMaxH3R2VImageSystemPrompt : miniMaxH3R2VSystemPrompt;
    useRegisterHandler({ name: 'turbo', handler: turboHandler });
    useRegisterHandler({ name: 'pdd', handler: pddHandler });
    const refModHandler = useMiniMaxH3RefModHandler();
    useRegisterHandler({ name: 'refmods', handler: refModHandler });
    return (
        <Layout>
            <ReferenceWiring />
            <GridLeft>
                <SectionAccordion
                    label='controls.references'
                    defaultExpanded
                    sx={{ mb: 3 }}
                >
                    <Box display='flex' flexDirection='column' gap={3}>
                        <ReferenceImages name='ref_images' />
                        <ReferenceVideos name='ref_videos' />
                        <ModArrayInput name='refmods' max={8} />
                        <ReferenceAudio name='ref_audio' />
                    </Box>
                </SectionAccordion>
                <TextInput name='prompt' multiline />
                <ChatComponent
                    systemPrompt={systemPrompt}
                    mediaFields={[
                        {
                            name: 'refmods',
                            kind: 'image',
                            itemField: 'id',
                            idbMod: true,
                        },
                        {
                            name: 'ref_images',
                            kind: 'image',
                            itemField: 'image',
                        },
                        {
                            name: 'ref_videos',
                            kind: 'video',
                            itemField: 'video',
                        },
                        {
                            name: 'ref_audio',
                            kind: 'audio',
                            itemField: 'audio',
                        },
                    ]}
                    transformFirstMessage={transformFirstMessage}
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
                <LengthControl />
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
                    <ReferenceScaling name='ref_image_size' />
                    <VideoInterpolationSlider />
                    <TurboLoraSelect />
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

export const MiniMaxH3R2VTab = (
    <WFTab
        label='MiniMax H3 R2V'
        value='MiniMax H3 R2V'
        group='I2V'
        receivers={[
            { name: 'ref_images', acceptedTypes: ['images'] },
            { name: 'ref_videos', acceptedTypes: ['gifs'] },
            { name: 'ref_audio', acceptedTypes: ['audio'] },
        ]}
        content={<Content />}
    />
);
