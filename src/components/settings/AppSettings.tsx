import { Settings } from '@mui/icons-material';
import { Box } from '@mui/material';
import { useContext, useRef } from 'react';
import { settings } from '../../hooks/settings';
import { useBooleanSetting } from '../../hooks/useSetting';
import { useTranslate } from '../../i18n/I18nContext';
import { autoscrollSlotProps } from '../controls/utils';
import { SectionAccordion } from '../controls/SectionAccordion';
import { DomainsExportImport } from '../export/DomainsExportImport';
import { ClearHistoryButton } from '../history/ClearHistoryButton';
import { LanguageSelect } from './LanguageSelect';
import { LLMSettings } from './LLMSettings';
import { NotificationSetting } from './NotificationSetting';
import { SettingCheckbox } from './SettingCheckbox';
import { Version } from './Version';
import { HiddenTabs } from './HiddenTabs';
import { ResetTabOrderButton } from './ResetTabOrderButton';
import { ResetDatabaseButton } from './ResetDatabaseButton';
import { SettingNumber } from './SettingNumber';
import { SettingMultichoice } from './SettingMultichoice';
import {
    WorkflowTabsContext,
    useFilteredTabs,
} from '../contexts/WorkflowTabsContext';

export const AppSettings = () => {
    const tr = useTranslate();
    const save_history = useBooleanSetting(settings.save_history);
    const tag_enabled = useBooleanSetting(settings.tag_completion);
    const { workflowTabs } = useContext(WorkflowTabsContext);
    const T2Itabs = useFilteredTabs('T2I');
    const ref = useRef<HTMLElement>(null);
    return (
        <SectionAccordion
            label='controls.settings'
            slotProps={autoscrollSlotProps(ref)}
            detailsRef={ref}
            icon={<Settings sx={{ mr: 1 }} />}
            summarySx={{
                '& .MuiAccordionSummary-content': { alignItems: 'center' },
            }}
            detailsSx={{ display: 'flex', flexDirection: 'column', gap: 1 }}
        >
            <Box display='flex' flexWrap='wrap' gap={1}>
                    <SettingCheckbox name={settings.save_history} />
                    <SettingCheckbox
                        name={settings.save_outputs_locally}
                        disabled={!save_history}
                    />
                    <SettingCheckbox name={settings.disable_help} />
                    <SettingCheckbox name={settings.enable_previews} />
                    <SettingCheckbox name={settings.tag_completion} />
                    <SettingCheckbox name={settings.chat_stream} />
                    <SettingCheckbox name={settings.letterbox_crop} />
                    <SettingCheckbox name={settings.connection_sound} />
                </Box>
                <Box
                    mb={1}
                    display='flex'
                    gap={2}
                    alignItems='center'
                    flexWrap='wrap'
                >
                    {/* Local copies are what survives a wiped input folder, so
                        how long they live is a user decision, not a constant. */}
                    <SettingNumber
                        name={settings.upload_retention_days}
                        defaultValue={7}
                        min={0}
                        step={1}
                        helperText={tr('settings.upload_retention_days_hint')}
                    />
                </Box>
                <LLMSettings />
                {tag_enabled && (
                    <Box
                        mb={1}
                        display='flex'
                        gap={2}
                        alignItems='center'
                        flexWrap='wrap'
                    >
                        <SettingNumber
                            name={settings.tag_number}
                            defaultValue={10}
                            min={0}
                            step={1}
                        />
                        <SettingMultichoice
                            values={workflowTabs}
                            name={settings.tag_enabled_tabs}
                            defaultValue={T2Itabs}
                        />
                    </Box>
                )}
                <Box
                    mb={1}
                    display='flex'
                    gap={2}
                    alignItems='center'
                    flexWrap='wrap'
                >
                    {/* The chat is where a saved construction pays for itself:
                        typed by its shortcut, expanded into the phrase the LLM
                        needs. Off on a tab means the chat there stays plain. */}
                    <SettingMultichoice
                        values={workflowTabs}
                        name={settings.custom_tags_chat_tabs}
                        defaultValue={workflowTabs}
                    />
                </Box>
                <Box
                    mb={1}
                    display='flex'
                    gap={2}
                    alignItems='center'
                    flexWrap='wrap'
                >
                    {/* Clearing a chat keeps the dialog it held, and how far
                        back that reaches is the user's call — every tab and
                        every chat section keeps that many, so the number is
                        deliberately small. Zero keeps nothing. */}
                    <SettingNumber
                        name={settings.chat_history_limit}
                        defaultValue={10}
                        min={0}
                        step={1}
                        helperText={tr('settings.chat_history_limit_hint')}
                    />
                </Box>
                <Box
                    mb={1}
                    display='flex'
                    gap={2}
                    alignItems='center'
                    flexWrap='wrap'
                >
                    <SettingMultichoice
                        values={workflowTabs}
                        name={settings.activation_tags_enabled_tabs}
                        defaultValue={T2Itabs}
                    />
                </Box>
                <NotificationSetting />
                <LanguageSelect />
                <ClearHistoryButton sx={{ mt: 5 }} />
                <ResetDatabaseButton />
                <HiddenTabs />
                <ResetTabOrderButton />
                <DomainsExportImport />
                <Version />
            </SectionAccordion>
    );
};
