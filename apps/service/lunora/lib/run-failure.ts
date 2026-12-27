/**
 * Failures the person cannot cause: the engine could not run or answered badly. One the website or its address caused
 * (`site_unreachable`, `engine_refused`) is not on the list, and neither is a check that ran out of time (`engine_timeout`, the
 * engine's answer did not come in time; `timeout`, the check never finished): a site that keeps the engine busy until it gives up
 * is the one case a person can cause on purpose, so pointing checks at one does not come free.
 */
const OUR_FAILURES: ReadonlySet<string> = new Set(["engine_bad_response", "engine_error", "engine_unavailable", "engine_unconfigured"]);

/** Whether a failed check's code says the failure was on our side, so the check does not use up one on request. */
export const isOurFailure = (code: string | undefined | null): boolean => code !== undefined && code !== null && OUR_FAILURES.has(code);
