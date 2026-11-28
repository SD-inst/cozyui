/**
 * A handler refusing to build the workflow for a reason the user can act on.
 *
 * `GenerateButton` resolves `messageKey` under `errors.` in the active locale
 * and shows that sentence instead of the generic handler-failure text, so a
 * check that runs while the workflow is being assembled stops the run with an
 * explanation rather than a stack trace or — worse — a render nobody asked for.
 */
export class GenerationError extends Error {
    constructor(
        readonly messageKey: string,
        readonly params?: Record<string, string | number>,
    ) {
        super(messageKey);
    }
}
