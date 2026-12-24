// Vitest setup for every test file. It lives under `src` so it is type-checked
// by the app project (JSX enabled) rather than the config project, which lets
// it reach the test polyglot.
import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { missingTranslations } from './i18n/missingKeys';
import { recordActWarning, takeActWarnings } from './testActWarnings';
// Registers the missing-key hook on the shared polyglots.
import './testUtils';

// React reports an update outside act through console.error. Keep the warning
// visible for diagnosis, but also collect it so the test fails instead of
// letting an asynchronous update slip through unnoticed. Other console errors
// are deliberately left alone: several tests intentionally render crashes.
const originalConsoleError = console.error;
console.error = (...args) => {
    recordActWarning(...args);
    originalConsoleError(...args);
};

afterEach(() => {
    const warnings = takeActWarnings();
    if (warnings.length) {
        throw new Error(
            `React updates were not wrapped in act(...):\n${warnings.join(
                '\n\n',
            )}`,
        );
    }
});

// jsdom never implements `Element.scrollTo`, which is how every scrolling
// container of the app keeps itself at the bottom. A component test that
// renders one would fail on the gap rather than on anything the code does.
Object.defineProperty(Element.prototype, 'scrollTo', {
    value: () => undefined,
    writable: true,
    configurable: true,
});

// A missing translation is a product bug: the component renders its raw key
// where a label should be. The polyglot records those keys instead of only
// warning (see `testUtils.ts`), so they fail the test that rendered them
// instead of scrolling past as console noise.
afterEach(() => {
    if (missingTranslations.size) {
        const keys = [...missingTranslations].sort().join('\n  ');
        missingTranslations.clear();
        throw new Error(`Missing translations rendered:\n  ${keys}`);
    }
});
