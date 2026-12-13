import { Box } from '@mui/material';
import { AdvancedSettings } from '../../controls/AdvancedSettings';
import { GenerateButton } from '../../controls/GenerateButton';
import { GridBottom, GridLeft, GridRight, Layout } from '../../controls/Layout';
import { ImageResult } from '../../controls/ImageResult';
import { LoraInput } from '../../controls/LoraInput';
import { MiniMaxH3CustomResolution } from '../../controls/MiniMaxH3CustomResolution';
import { MiniMaxH3ResolutionSelector } from '../../controls/MiniMaxH3ResolutionSelector';
import { ModelSelectAutocomplete } from '../../controls/ModelSelectAutocomplete';
import { PromptUpsampleToggle } from '../../controls/PromptUpsampleToggle';
import { SamplerSelectInput } from '../../controls/SamplerSelectInput';
import { SeedInput } from '../../controls/SeedInput';
import { SliderInput } from '../../controls/SliderInput';
import { TextInput } from '../../controls/TextInput';
import { UpsampledPromptPanel } from '../../controls/UpsampledPromptPanel';
import { WFTab } from '../../WFTab';
import { useWatchForm } from '../../../hooks/useWatchForm';

/**
 * The text-to-image sibling of `Ideogram 4.6 Edit` — same model, same rewrite
 * of the request, same schedule, so the controls and their order are the same
 * too: what the run is about in the plain column, everything that only tunes
 * it under Advanced parameters. What the edit tab has in place of pictures and
 * snapback is the canvas: an aspect list and a megapixel slider, or a size
 * picked by hand.
 */
const Content = () => {
    // Both switches default to on, so a value that has not landed yet — a
    // restored session, the first render — reads as on rather than hiding the
    // parameters the run is about to use.
    const magic = useWatchForm('magic_prompt') !== false;
    const customSize = useWatchForm('custom_resolution.enabled') === true;
    return (
        <Layout>
            <GridLeft>
                <TextInput name='prompt' multiline sx={{ mt: 2, mb: 1 }} />
                <PromptUpsampleToggle
                    name='magic_prompt'
                    defaultValue={true}
                    tooltip='magic_prompt'
                />
                {/* The canvas: the toggle sits above whichever pair drives it, so
                    it stays put while the pair under it changes. The aspect list
                    and the megapixel slider drive the workflow's own Resolution
                    Selector; the toggle replaces that node with a size picked by
                    hand. Both pairs stay mounted — a control that is not
                    registered reads as a missing value when the generation
                    runs. */}
                <MiniMaxH3CustomResolution
                    defaultWidth={1152}
                    defaultHeight={1728}
                />
                <Box sx={customSize ? { display: 'none' } : undefined}>
                    <MiniMaxH3ResolutionSelector
                        name='aspect_ratio'
                        defaultValue='2:3 (Portrait Photo)'
                    />
                    {/* The node's own widget stops at 16 megapixels and the
                        server refuses a value past its declared range. */}
                    <SliderInput
                        name='megapixels'
                        defaultValue={2}
                        min={0.5}
                        max={16}
                        step={0.1}
                    />
                </Box>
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
                <ImageResult />
                <UpsampledPromptPanel toggleField='magic_prompt' />
            </GridRight>
            <GridBottom>
                <GenerateButton />
            </GridBottom>
        </Layout>
    );
};

export const Ideogram46Tab = (
    <WFTab
        label='Ideogram 4.6'
        value='Ideogram 4.6'
        group='T2I'
        content={<Content />}
    />
);
