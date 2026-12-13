import '@fontsource/roboto/400.css';
import './App.css';
import { ConfigLoader } from './ConfigLoader';
import { Progress } from './components/Progress';
import { VerticalBox } from './components/VerticalBox';
import { WSReceiver } from './components/WSReceiver';
import { WorkflowTabs } from './components/WorkflowTabs';
import { FilterContextProvider } from './components/contexts/FilterContextProvider';
import { ResultOverrideContextProvider } from './components/contexts/ResultOverrideContextProvider';
import { ThemeContext } from './components/contexts/ThemeContext';
import { WorkflowTabsContextProvider } from './components/contexts/WorkflowTabsContextProvider';
import { InterruptButton } from './components/controls/InterruptButton';
import { NotificationSound } from './components/controls/NotificationSound';
import { TagLoader } from './components/controls/TagAutocomplete';
import { ThemedToaster } from './components/controls/ThemedToaster';
import { HistoryPanel } from './components/history/HistoryPanel';
import { PresetPanel } from './components/presets/PresetPanel';
import { SessionsPanel } from './components/sessions/SessionsPanel';
import { CustomTagsPanel } from './components/tags/CustomTagsPanel';
import { AppSettings } from './components/settings/AppSettings';
import { ACEMusicFlashTab } from './components/tabs/audio/ACEMusicFlash';
import { ACEStepTab } from './components/tabs/audio/ACEStep';
import { ChatterboxTab } from './components/tabs/audio/ChatterboxTTS';
import { ChatterboxDialogTab } from './components/tabs/audio/ChatterboxTTSDialog';
import { ChromaTab } from './components/tabs/t2i/Chroma';
import { ChromaUpscaleTab } from './components/tabs/upscale/ChromaUpscale';
import { FluxTab } from './components/tabs/t2i/Flux';
import { Flux2Tab } from './components/tabs/t2i/Flux2';
import { Flux2KleinImageEditTab } from './components/tabs/i2i/Flux2KleinImageEdit';
import { FluxKontextTab } from './components/tabs/i2i/FluxKontext';
import { HiDreamTab } from './components/tabs/t2i/HiDream';
import { Krea2Tab } from './components/tabs/t2i/Krea2';
import { MossImageTab } from './components/tabs/t2i/MossImage';
import { PH3Tab } from './components/tabs/t2i/PH3';
import { PH3EditTab } from './components/tabs/i2i/PH3Edit';
import { H3ImageTab } from './components/tabs/t2i/H3Image';
import { H3ImageEditTab } from './components/tabs/i2i/H3ImageEdit';
import { Ideogram46Tab } from './components/tabs/t2i/Ideogram46';
import { Ideogram46EditTab } from './components/tabs/i2i/Ideogram46Edit';
import { HiDreamO1Tab } from './components/tabs/i2i/HiDreamO1';
import { Hunyan15I2VTab } from './components/tabs/i2v/Hunyuan15I2V';
import { Hunyan15T2VTab } from './components/tabs/t2v/Hunyuan15T2V';
import { HunyanI2VTab } from './components/tabs/i2v/HunyuanI2V';
import { HunyanI2VKJTab } from './components/tabs/i2v/HunyuanI2VKJ';
import { HunyanT2VTab } from './components/tabs/t2v/HunyuanT2V';
import { HunyanT2VKJTab } from './components/tabs/t2v/HunyuanT2VKJ';
import { HunyanUpscale } from './components/tabs/upscale/HunyuanUpscale';
import { LTX2I2VTab } from './components/tabs/i2v/LTX2I2V';
import { LTX2T2VTab } from './components/tabs/t2v/LTX2T2V';
import { MMAudioTab } from './components/tabs/audio/MMAudio';
import { QwenImageTab } from './components/tabs/t2i/QwenImage';
import { QwenImageEditTab } from './components/tabs/i2i/QwenImageEdit';
import { QwenImage21Tab } from './components/tabs/i2i/QwenImage21';
import { SDTab } from './components/tabs/t2i/SD';
import { SDUpscaleTab } from './components/tabs/upscale/SDUpscale';
import { SongBloomTab } from './components/tabs/audio/SongBloom';
import { StableAudioTab } from './components/tabs/audio/StableAudio';
import { TranscribeTab } from './components/tabs/audio/Transcribe';
import { VibeVoiceTab } from './components/tabs/audio/VibeVoiceTTS';
import { VibeVoiceDialogTab } from './components/tabs/audio/VibeVoiceTTSDialog';
import { BreezeSingleSpeakerTab } from './components/tabs/audio/BreezeSingleSpeaker';
import { BreezeMultiSpeakerTab } from './components/tabs/audio/BreezeMultiSpeaker';
import { Drama3Tab } from './components/tabs/audio/Drama3';
import { YuE2Tab } from './components/tabs/audio/YuE2';
import { YuE2CoverTab } from './components/tabs/audio/YuE2Cover';
import { VideoInterpolationTab } from './components/tabs/upscale/VideoInterpolation';
import { VideoJoinTab } from './components/tabs/upscale/VideoJoin';
import { WanI2VTab } from './components/tabs/i2v/WanI2V';
import { WanI2V2STab } from './components/tabs/i2v/WanI2V2S';
import { WanI2VITTab } from './components/tabs/i2v/WanI2VIT';
import { WanT2VTab } from './components/tabs/t2v/WanT2V';
import { ZImageTab } from './components/tabs/t2i/ZImage';
import { I18nContextProvider } from './i18n/I18nContextProvider';
import { AnimaTab } from './components/tabs/t2i/Anima';
import { LTX23T2VTab } from './components/tabs/t2v/LTX23T2V';
import { MiniMaxH3T2VTab } from './components/tabs/t2v/MiniMaxH3T2V';
import { LTX23I2VTab } from './components/tabs/i2v/LTX23I2V';
import { LTX23V2VTab } from './components/tabs/v2v/LTX23V2V';
import { MiniMaxH3I2VTab } from './components/tabs/i2v/MiniMaxH3I2V';
import { MiniMaxH3R2VTab } from './components/tabs/i2v/MiniMaxH3R2V';
import { MiniMaxH3AudioTab } from './components/tabs/audio/MiniMaxH3Audio';
import { RefModManagerTab } from './components/tabs/t2v/RefModManager';
import { useTranslate } from './i18n/I18nContext';
import { CrashBoundary } from './components/CrashNotice';

// History, sessions, presets, custom tags and settings are secondary UI
// sitting next to the generation controls. Each gets its own boundary so one of
// them breaking says so in place instead of taking the whole page down.
const SidePanels = () => {
    const tr = useTranslate();
    return (
        <>
            <CrashBoundary section={tr('controls.history')}>
                <HistoryPanel />
            </CrashBoundary>
            <CrashBoundary section={tr('sessions.title')}>
                <SessionsPanel />
            </CrashBoundary>
            <CrashBoundary section={tr('presets.title')}>
                <PresetPanel />
            </CrashBoundary>
            <CrashBoundary section={tr('customTags.title')}>
                <CustomTagsPanel />
            </CrashBoundary>
            <CrashBoundary section={tr('controls.settings')}>
                <AppSettings />
            </CrashBoundary>
        </>
    );
};

function App() {
    return (
        <ThemeContext>
            <I18nContextProvider>
                <ConfigLoader />
                <TagLoader />
                <ResultOverrideContextProvider>
                    <WSReceiver />
                    <VerticalBox>
                        <WorkflowTabsContextProvider>
                            <WorkflowTabs>
                                {HunyanT2VTab}
                                {LTX2T2VTab}
                                {LTX23T2VTab}
                                {MiniMaxH3T2VTab}
                                {RefModManagerTab}
                                {Hunyan15T2VTab}
                                {WanI2VTab}
                                {WanT2VTab}
                                {Krea2Tab}
                                {MossImageTab}
                                {PH3Tab}
                                {H3ImageTab}
                                {SDTab}
                                {ChromaTab}
                                {AnimaTab}
                                {ZImageTab}
                                {QwenImageTab}
                                {Ideogram46Tab}
                                {FluxKontextTab}
                                {QwenImageEditTab}
                                {QwenImage21Tab}
                                {Flux2KleinImageEditTab}
                                {PH3EditTab}
                                {H3ImageEditTab}
                                {Ideogram46EditTab}
                                {WanI2VITTab}
                                {LTX2I2VTab}
                                {LTX23I2VTab}
                                {LTX23V2VTab}
                                {MiniMaxH3I2VTab}
                                {MiniMaxH3R2VTab}
                                {WanI2V2STab}
                                {HunyanI2VTab}
                                {Hunyan15I2VTab}
                                {HiDreamTab}
                                {HiDreamO1Tab}
                                {FluxTab}
                                {Flux2Tab}
                                {HunyanT2VKJTab}
                                {HunyanI2VKJTab}
                                {StableAudioTab}
                                {MMAudioTab}
                                {MiniMaxH3AudioTab}
                                {ChatterboxTab}
                                {ChatterboxDialogTab}
                                {VibeVoiceTab}
                                {VibeVoiceDialogTab}
                                {BreezeSingleSpeakerTab}
                                {BreezeMultiSpeakerTab}
                                {Drama3Tab}
                                {ACEMusicFlashTab}
                                {ACEStepTab}
                                {SongBloomTab}
                                {YuE2Tab}
                                {YuE2CoverTab}
                                {TranscribeTab}
                                {SDUpscaleTab}
                                {HunyanUpscale}
                                {ChromaUpscaleTab}
                                {VideoInterpolationTab}
                                {VideoJoinTab}
                            </WorkflowTabs>
                            <Progress />
                            <InterruptButton />
                            <FilterContextProvider>
                                <SidePanels />
                            </FilterContextProvider>
                        </WorkflowTabsContextProvider>
                    </VerticalBox>
                    <ThemedToaster />
                    <NotificationSound />
                </ResultOverrideContextProvider>
            </I18nContextProvider>
        </ThemeContext>
    );
}

export default App;
