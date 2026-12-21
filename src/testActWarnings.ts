import { format } from 'node:util';

const warnings: string[] = [];

const isActWarning = (args: unknown[]) =>
    args.some(
        (arg) =>
            typeof arg === 'string' && arg.includes('not wrapped in act'),
    );

/**
 * Record React's act warning without hiding other console errors. Tests that
 * replace console.error must call this from their mock so they cannot bypass
 * the global gate.
 */
export const recordActWarning = (
    ...args: Parameters<typeof console.error>
) => {
    if (isActWarning(args)) {
        warnings.push(format(...args));
    }
};

/** Take and clear the warnings belonging to the current test. */
export const takeActWarnings = () => warnings.splice(0);
