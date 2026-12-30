/** What one consent state may take in all (`captureState`), and the least it is started with: the engine's schedule of the four states reads both. */
const STATE_BUDGET_MS = 27_000;

/**
 * A state is not started with less than this left of the time the consent states share: it could not load the page, wait for the banner and read
 * it again, and would only report that the time ran out, after taking the browser's time.
 */
const MIN_STATE_MS = 10_000;

export { MIN_STATE_MS, STATE_BUDGET_MS };
