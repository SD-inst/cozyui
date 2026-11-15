import { CopyTextButton } from '../../controls/CopyTextButton';
import { FileUpload } from '../../controls/FileUpload';
import { GenerateButton } from '../../controls/GenerateButton';
import { GridBottom, GridLeft, GridRight, Layout } from '../../controls/Layout';
import { TextResultPanel } from '../../controls/TextResultPanel';
import { UploadType } from '../../controls/UploadType';
import { WFTab } from '../../WFTab';
import { useTranslate } from '../../../i18n/I18nContext';

// One file in, the recognized text out — nothing to tune. The model the
// workflow loads is fixed in api/transcribe.json, and the transcription is the
// tab's only result, so the panel that shows it starts open.
const Content = () => {
    const tr = useTranslate();
    return (
        <Layout>
            <GridLeft>
                <FileUpload name='audio' type={UploadType.AUDIO} />
            </GridLeft>
            <GridRight>
                <TextResultPanel
                    index={0}
                    title={tr('controls.transcription')}
                    defaultExpanded
                    renderAction={(text) => <CopyTextButton text={text} />}
                />
            </GridRight>
            <GridBottom>
                <GenerateButton requiredControls='audio' />
            </GridBottom>
        </Layout>
    );
};

export const TranscribeTab = (
    <WFTab
        label='Transcribe'
        value='Transcribe'
        group='Audio'
        receivers={[{ name: 'audio', acceptedTypes: 'audio' }]}
        content={<Content />}
    />
);
