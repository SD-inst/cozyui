import { describe, expect, it } from 'vitest';
import { recordActWarning, takeActWarnings } from './testActWarnings';

describe('React act warning recorder', () => {
    it('collects only act warnings and clears them when read', () => {
        recordActWarning('an ordinary console error');
        recordActWarning(
            'Warning: An update to %s inside a test was not wrapped in act(...).',
            'Example',
        );

        const warnings = takeActWarnings();
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toContain('Example');
        expect(takeActWarnings()).toHaveLength(0);
    });
});
