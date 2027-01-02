import { Box, Typography, useEventCallback } from '@mui/material';
import { useEffect } from 'react';
import { useController, useWatch } from 'react-hook-form';
import { AdvancedSettings } from '../../controls/AdvancedSettings';
import { ArrayInput } from '../../controls/ArrayInput';
import { FileUpload } from '../../controls/FileUpload';
import { GenerateButton } from '../../controls/GenerateButton';
import { GridBottom, GridLeft, GridRight, Layout } from '../../controls/Layout';
import { LengthInput } from '../../controls/LengthSlider';
import { MiniMaxH3LatentUpscale } from '../../controls/MiniMaxH3LatentUpscale';
import { H3SparseAttention } from '../../controls/H3SparseAttention';
import { MiniMaxH3CustomResolution } from '../../controls/MiniMaxH3CustomResolution';
import { MiniMaxH3ResolutionSelector } from '../../controls/MiniMaxH3ResolutionSelector';
import { UseResolutionButton } from '../../controls/UseResolutionButton';
import { MiniMaxH3Steps } from '../../controls/MiniMaxH3Steps';
import { TurboPDDToggle } from '../../controls/TurboPDDToggle';
import { MiniMaxH3SpectrumControls } from '../../controls/MiniMaxH3SpectrumControls';
import { MiniMaxH3AudioRefiner } from '../../controls/MiniMaxH3AudioRefiner';
import { MiniMaxH3DeSmear } from '../../controls/MiniMaxH3DeSmear';
import { MiniMaxH3SigmaShiftControls } from '../../controls/MiniMaxH3SigmaShiftControls';
import { SectionAccordion } from '../../controls/SectionAccordion';
import { VideoInterpolationSlider } from '../../controls/VideoInterpolationSlider';

import { Workflow } from '../../../api/graph';
import { useMiniMaxH3FirstMessageTransform } from '../../../hooks/useMiniMaxH3FirstMessageTransform';
import { useFileSeconds } from '../../../hooks/useFileResolution';
import { useMiniMaxH3PDDHandler } from '../../../hooks/useMiniMaxH3PDDHandler';
import { useMiniMaxH3TurboHandler } from '../../../hooks/useMiniMaxH3TurboHandler';
import { useMiniMaxH3RefModHandler } from '../../../hooks/useMiniMaxH3RefModHandler';
import { ModArrayInput } from '../../controls/ModArrayInput';
import { useTranslate } from '../../../i18n/I18nContext';
import { controlType } from '../../../redux/config';
import { ChatComponent } from '../../chat/ChatComponent';
import {
    h3ModsMediaField,
    type h3AssetFieldsType,
} from '../../chat/h3Assets';
import { type mediaFieldType } from '../../chat/chatAssets';
import { useRegisterHandler } from '../../contexts/TabContext';
import { LoraInput } from '../../controls/LoraInput';
import { keyframeHandler } from '../../controls/MiniMaxH3KeyframeHandler';
import {
    applyReferenceWiring,
    keepsReference,
} from '../../controls/MiniMaxH3ReferenceWiring';
import {
    applyReferenceAudios,
    applyReferenceImages,
    applyReferenceVideos,
    TReferenceAudioRow,
    TReferenceImageRow,
    TReferenceVideoRow,
} from '../../controls/MiniMaxH3ReferenceRows';
import {
    anchorAudioLayoutFor,
    anchorLayoutFor,
    anchorLengthInfo,
    AUDIO_TRIM_MAX,
    clipFramesOf,
    FPS,
    KEYFRAME_MAX_FRAME,
    snapTrim,
    TRIM_MARKS,
    TRIM_MAX,
    TRIM_NONE,
    TRIM_STEP,
} from '../../controls/MiniMaxH3LatentAnchor';
import { MiniMaxH3LoopSetup } from './MiniMaxH3LoopSetup';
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

// The chat's attachments, in the order it attaches them, and what each field
// is to the run: one constant feeds both, so the labels the first message
// writes can only name a file the model was given.
//
// The order is the run's own presentation order — pictures, then videos, then
// audio — so that in the common case the Nth image of the message really is
// `<Picture N>` and a model that counts attachments counts correctly. A mod
// comes last because it owns no label at all: it conditions the run through
// latents, and putting its cover in front of the pictures only ever made every
// picture number come out one too high.
const r2vChatFields: mediaFieldType[] = [
    { name: 'ref_images', kind: 'image', itemField: 'image' },
    { name: 'ref_videos', kind: 'video', itemField: 'video' },
    { name: 'ref_audio', kind: 'audio', itemField: 'audio' },
    h3ModsMediaField,
];
const r2vChatAssets: h3AssetFieldsType = {
    mods: h3ModsMediaField.name,
    images: 'ref_images',
    videos: 'ref_videos',
    audios: 'ref_audio',
};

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
const audioValue = {
    audio: '',
    trim: 0,
    last: false,
    keyframe: false,
    latent: false,
    reference: false,
    keyframe_frame: 0,
};
const videoValue = {
    video: '',
    no_audio: false,
    trim: TRIM_NONE,
    last: false,
    // The clip's frame count, measured from the file (see `ClipFrames`).
    frames: 0,
    keyframe: false,
    latent: false,
    reference: false,
    keyframe_frame: 0,
};

/**
 * The reference-row trim. Off (`0`) the clip reaches the run whole: nothing is
 * cut, which is what a row used as a plain reference wants. Every other value
 * is a rung of the ladder the VAE freezes as it is, and a value typed into the
 * number box is snapped to one on the way in, so the number on the slider is
 * the number of frames the row holds.
 *
 * Which rung a typed value lands on follows the row's `latent` toggle. A latent
 * anchor freezes the region its clip is spliced into, so it takes the rung at or
 * above the ask; a row that only conditions the model takes the one at or below
 * it, because `MiniMaxH3AddGuide` and the reference node each crop a longer clip
 * down to the grid themselves and say nothing about it. The two rungs come off
 * the same ladder, so flipping the toggle never leaves the stored value off it.
 */
const TrimInput = ({ name, label }: { name: string; label: string }) => {
    const { setValue } = useFormContext();
    const latent = useWatch({
        name: name.replace(/\.trim$/, '.latent'),
        defaultValue: false,
    });
    return (
        <LengthInput
            name={name}
            label={label}
            tooltip='ref_video_trim'
            min={TRIM_NONE}
            max={TRIM_MAX}
            step={TRIM_STEP}
            marks={TRIM_MARKS}
            fps={FPS}
            defaultValue={TRIM_NONE}
            onChange={(next: number) =>
                setValue(name, snapTrim(next, !!latent), { shouldDirty: true })
            }
            sx={{ minWidth: 200, flex: 1 }}
        />
    );
};

/**
 * Measures the clip the row points at and keeps its frame count in the row.
 * The length an anchor freezes has to be a literal in the graph — it sizes the
 * per-slot mask and the audio window — and the browser is the only place the
 * clip's length is known, so the row stores it while the trim is off and a row
 * anchored without a trim can freeze the clip itself rather than the one chunk
 * that is always safe. 24 fps is the rate every reference row is resampled to,
 * so seconds convert straight.
 */
const ClipFrames = ({ name }: { name: string }) => {
    const { setValue } = useFormContext();
    const filename = useWatch({ name });
    const seconds = useFileSeconds(
        typeof filename === 'string' ? filename : undefined,
    );
    useEffect(() => {
        const frames = seconds ? clipFramesOf(seconds) : 0;
        if (frames > 0) {
            setValue(name.replace(/\.video$/, '.frames'), frames, {
                shouldDirty: false,
            });
        }
    }, [seconds, name, setValue]);
    return null;
};

/**
 * The trim of an audio row, in the seconds its own file is measured in. Audio
 * has no chunk ladder for a slider to walk, so this one is free; off, the file
 * reaches the run whole.
 */
const AudioTrimInput = ({ name }: { name: string }) => (
    <SliderInput
        name={name}
        label='trim'
        min={0}
        max={AUDIO_TRIM_MAX}
        step={0.25}
        defaultValue={0}
        sx={{ minWidth: 200, flex: 1 }}
    />
);

const KeyframeControl = ({
    name,
    video = false,
    audio = false,
}: {
    name: string;
    video?: boolean;
    audio?: boolean;
}) => {
    const tr = useTranslate();
    const frameName = name.replace(/\.keyframe$/, '.keyframe_frame');
    const latentName = name.replace(/\.keyframe$/, '.latent');
    const trimName = name.replace(/\.keyframe$/, '.trim');
    const framesName = name.replace(/\.keyframe$/, '.frames');
    const enabled = useWatch({ name, defaultValue: false });
    const latent = useWatch({ name: latentName, defaultValue: false });
    const frame = useWatch({ name: frameName, defaultValue: 0 });
    const trim = useWatch({ name: trimName, defaultValue: 0 });
    const clipFrames = useWatch({ name: framesName, defaultValue: 0 });
    const length = useWatch({ name: 'length', defaultValue: 5 });
    const layout =
        video && (enabled || latent)
            ? anchorLayoutFor(
                  length,
                  frame,
                  trim,
                  clipFrames || undefined,
                  latent,
              )
            : null;
    const audioLayout =
        // Only the latent anchor has a bounded span to state: the node crops an
        // audio guide to whatever is left of the video, so a guide reaches from
        // its frame to the end and has no last frame to name.
        audio && latent
            ? anchorAudioLayoutFor(length, frame, trim)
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
            {/* A video guide that shares its row with a latent anchor moves on
                the anchor's grid, so the two keep landing on the same frames at
                the same place. On its own the guide sits at any frame the
                model's time axis can name, and only the run's end pushes it
                back. */}
            {(enabled || latent) && (
                <LengthInput
                    name={frameName}
                    label='keyframe_position'
                    min={0}
                    max={KEYFRAME_MAX_FRAME}
                    step={video && latent ? 17 : 1}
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
            {audioLayout && (
                <Typography variant='caption' color='text.secondary'>
                    {tr('controls.anchor_frozen', {
                        start: audioLayout.frozenStart,
                        end: audioLayout.frozenEnd,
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
        (api: Workflow, value: TReferenceImageRow[], control: controlType) => {
            if (!control.node_id) {
                return;
            }
            applyReferenceImages(api, control.node_id, value || [], {
                mode: getValues('ref_image_size'),
                megapixels: getValues('ref_megapixels') || 1,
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
            <UseResolutionButton name='image' />
            <KeyframeControl name='keyframe' />
            <ReferenceControl name='reference' />
        </ArrayInput>
    );
};

const ReferenceAudio = ({ name }: { name: string }) => {
    const handler = useEventCallback(
        (api: Workflow, value: TReferenceAudioRow[], control: controlType) => {
            if (!control.node_id) {
                return;
            }
            applyReferenceAudios(api, control.node_id, value || []);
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
            <Box display='flex' flexWrap='wrap' alignItems='center' gap={4}>
                <AudioTrimInput name='trim' />
                <ToggleInput name='last' label='ref_last' sx={{ mt: 1 }} />
            </Box>
            <KeyframeControl name='keyframe' audio />
            <ReferenceControl name='reference' />
        </ArrayInput>
    );
};

const ReferenceVideos = ({ name }: { name: string }) => {
    const { getValues } = useFormContext();

    const handler = useEventCallback(
        (api: Workflow, value: TReferenceVideoRow[], control: controlType) => {
            if (!control.node_id) {
                return;
            }
            applyReferenceVideos(api, control.node_id, value || [], {
                mode: getValues('ref_image_size'),
                megapixels: getValues('ref_megapixels') || 1,
            });

            // The anchor machinery digs every reference source back out of the
            // conditioning node — pictures, clips and standalone audio alike —
            // so it runs at the end of the three reference controls, whose
            // `order` puts the images and the audio ahead of this one.
            keyframeHandler(
                api,
                getValues('ref_images') || [],
                getValues('ref_videos') || [],
                getValues('ref_audio') || [],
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
            <ClipFrames name='video' />
            <UseResolutionButton name='video' />
            <ToggleInput name='no_audio' label='no_audio' />
            <Box display='flex' flexWrap='wrap' alignItems='center' gap={4}>
                <TrimInput name='trim' label='ref_video_trim' />
                <ToggleInput name='last' label='ref_last' sx={{ mt: 1 }} />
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
                getValues('ref_audio') || [],
            );
        },
    );
    useRegisterHandler({ name: 'reference_wiring', handler });
    return null;
};

const Content = () => {
    const turboHandler = useMiniMaxH3TurboHandler();
    const pddHandler = useMiniMaxH3PDDHandler();
    const transformFirstMessage = useMiniMaxH3FirstMessageTransform({
        fields: r2vChatFields,
        assets: r2vChatAssets,
        aspectField: 'aspect_ratio',
    });
    const length = useWatch({ name: 'length', defaultValue: 5 });
    const customResolutionEnabled = useWatch({
        name: 'custom_resolution.enabled',
        defaultValue: false,
    });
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
                    mediaFields={r2vChatFields}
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
                    <MiniMaxH3DeSmear />
                    <ReferenceScaling name='ref_image_size' />
                    <VideoInterpolationSlider />
                    <TurboLoraSelect bypass />
                    {/* Last, and clear of the controls above: it is an action
                        over the whole tab, not one more parameter. */}
                    <MiniMaxH3LoopSetup />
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
