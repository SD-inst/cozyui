import { useEffect } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import {
    parseStructuredPrompt,
    pickSection,
} from '../utils/structuredPrompt';

/**
 * Splits a structured chat answer into the tab's real fields.
 *
 * A chat that generates more than one field at once (a caption and its lyrics,
 * for example) has nowhere to put the answer but a single form field, so it
 * writes the whole structured text into one transient field — `prompt` by
 * default — when the user sends it to the prompt. This watches that field,
 * distributes the `// section` blocks into the fields named by `sections`
 * (`[section name, form field]`, matched ignoring case) and clears the
 * transient field afterwards, so it never lingers in the form or in another
 * tab's send menu.
 *
 * Pass the mapping as a module-level constant: its identity is an effect
 * dependency.
 */
export const useStructuredPromptReceiver = (
    sections: [string, string][],
    source = 'prompt',
) => {
    const { setValue, unregister } = useFormContext();
    const value = useWatch({ name: source });
    useEffect(() => {
        if (!value) {
            return;
        }
        const parsed = parseStructuredPrompt(value);
        for (const [section, field] of sections) {
            const text = pickSection(parsed, section);
            if (text !== undefined) {
                setValue(field, text);
            }
        }
        setValue(source, '');
        unregister(source);
    }, [value, sections, source, setValue, unregister]);
};
