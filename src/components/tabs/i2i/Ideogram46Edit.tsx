import { Box, Typography } from '@mui/material';
import { AdvancedSettings } from '../../controls/AdvancedSettings';
import { BypassToggle } from '../../controls/BypassToggle';
import { GenerateButton } from '../../controls/GenerateButton';
import { GridBottom, GridLeft, GridRight, Layout } from '../../controls/Layout';
import { IdeogramImages } from '../../controls/IdeogramImages';
import { ImageResult } from '../../controls/ImageResult';
import { LoraInput } from '../../controls/LoraInput';
import { ModelSelectAutocomplete } from '../../controls/ModelSelectAutocomplete';
import { PromptUpsampleToggle } from '../../controls/PromptUpsampleToggle';
import { SamplerSelectInput } from '../../controls/SamplerSelectInput';
import { SeedInput } from '../../controls/SeedInput';
import { SliderInput } from '../../controls/SliderInput';
import { TextInput } from '../../controls/TextInput';
import { ToggleInput } from '../../controls/ToggleInput';
import { UpsampledPromptPanel } from '../../controls/UpsampledPromptPanel';
import { WFTab } from '../../WFTab';
import { useTranslate } from '../../../i18n/I18nContext';
import { useWatchForm } from '../../../hooks/useWatchForm';
import { activeEntries } from '../../../utils/arraySlots';
import { IdeogramImageEntry } from '../../controls/IdeogramImagesHandler';

const Content = () => {
    const tr = useTranslate();
    const images: IdeogramImageEntry[] = useWatchForm('images');
    const hasImage = activeEntries(images).some((i) => !!i.image);
    // Both switches default to on, so a value that has not landed yet — a
    // restored session, the first render — reads as on rather than hiding the
    // parameters the run is about to use.
    const magic = useWatchForm('magic_prompt') !== false;
    const snapback = useWatchForm('snapback') !== false;
    return (
        <Layout>
            <GridLeft>
                <IdeogramImages name='images' />
                <Typography variant='caption' color='textSecondary'>
                    {tr('controls.ideogram_picture_numbering_note')}
                </Typography>
                <TextInput name='prompt' multiline sx={{ mt: 2, mb: 1 }} />
                {/* The two things a chain of edits leans on stay in plain sight:
                    the rewrite of the request, and the restoring of the pixels
                    the edit did not touch. What they do with each other is what
                    the sliders in Advanced parameters would tune. */}
                <PromptUpsampleToggle
                    name='magic_prompt'
                    defaultValue={true}
                    tooltip='magic_prompt'
                />
                <BypassToggle
                    name='snapback'
                    label='snapback'
                    defaultValue={true}
                    tooltip='snapback'
                />
                {/* 12 steps is the model's only preset (V4_6_TURBO_12), and it
                    runs without classifier-free guidance — there is no CFG to
                    offer; the sliders under Advanced parameters shape the
                    schedule those steps walk. */}
                <SliderInput name='steps' defaultValue={12} min={1} max={40} />
                <SamplerSelectInput name='sampler' defaultValue='euler' />
                <AdvancedSettings>
                    <ModelSelectAutocomplete
                        name='model'
                        type='ideogram'
                        component='UNETLoader'
                        field='unet_name'
                        sx={{ mb: 2 }}
                    />
                    {/* Each group is kept mounted and only hidden: an
                        unregistered control reads as a missing value when the
                        generation runs. */}
                    <Box sx={magic ? undefined : { display: 'none' }}>
                        <SeedInput name='magic_seed' defaultValue={1024} />
                        <SliderInput
                            name='magic_temperature'
                            defaultValue={0.7}
                            min={0}
                            max={2}
                            step={0.01}
                            tooltip='magic_temperature'
                        />
                        <SliderInput
                            name='magic_top_k'
                            defaultValue={20}
                            min={0}
                            max={200}
                            step={1}
                        />
                        <SliderInput
                            name='magic_top_p'
                            defaultValue={0.8}
                            min={0}
                            max={1}
                            step={0.01}
                        />
                        <SliderInput
                            name='magic_max_length'
                            defaultValue={8192}
                            min={512}
                            max={16384}
                            step={128}
                        />
                    </Box>
                    <SliderInput
                        name='schedule_mu'
                        defaultValue={1.25}
                        min={-5}
                        max={5}
                        step={0.05}
                        tooltip='schedule_mu'
                    />
                    <SliderInput
                        name='schedule_std'
                        defaultValue={2.25}
                        min={0.1}
                        max={5}
                        step={0.05}
                        tooltip='schedule_std'
                    />
                    <SliderInput
                        name='schedule_alpha'
                        defaultValue={0.25}
                        min={0}
                        max={2}
                        step={0.05}
                        tooltip='schedule_alpha'
                    />
                    <Box sx={snapback ? undefined : { display: 'none' }}>
                        <SliderInput
                            name='snapback_threshold'
                            defaultValue={15}
                            min={0}
                            max={255}
                            step={0.5}
                            tooltip='snapback_threshold'
                        />
                        <SliderInput
                            name='snapback_blur'
                            defaultValue={8}
                            min={0}
                            max={64}
                            step={0.5}
                            tooltip='snapback_blur'
                        />
                        <SliderInput
                            name='snapback_feather'
                            defaultValue={60}
                            min={0}
                            max={512}
                            step={1}
                            tooltip='snapback_feather'
                        />
                        <ToggleInput
                            name='snapback_shade_match'
                            defaultValue={true}
                            tooltip='snapback_shade_match'
                        />
                    </Box>
                </AdvancedSettings>
                <SliderInput
                    name='batch_size'
                    min={1}
                    max={10}
                    defaultValue={1}
                />
                <LoraInput name='lora' type='ideogram' sx={{ mt: 1 }} />
                <SeedInput name='seed' defaultValue={1024} />
            </GridLeft>
            <GridRight>
                <ImageResult
                    sendTargetTab='Ideogram 4.6 Edit'
                    sendLabel='send_back'
                />
                <UpsampledPromptPanel toggleField='magic_prompt' />
            </GridRight>
            <GridBottom>
                <GenerateButton disabled={!hasImage} />
            </GridBottom>
        </Layout>
    );
};

export const Ideogram46EditTab = (
    <WFTab
        label='Ideogram 4.6 Edit'
        value='Ideogram 4.6 Edit'
        group='I2I'
        receivers={[{ name: 'images', acceptedTypes: 'images' }]}
        content={<Content />}
    />
);
