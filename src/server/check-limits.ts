import { FETCH_LIMITS } from "@/lib/site-check/fetch.server";
import { SHOP_BUDGET_MS } from "@/lib/site-check/shop/run.server";

/**
 * What a check may take in all: the service gives up on the engine after 120 seconds. The HTTP scan that follows the browser
 * steps may take 20 seconds and the report a little more, so the page speed measurement gets what is left of the time before
 * that, never more than its own budget.
 */
const CHECK_LIMIT_MS = 120_000;

/** What the report needs once everything else is done. */
const REPORT_RESERVE_MS = 8000;
/** The least the link check gets when the browser steps took what they may: it takes what is left, at most `LINK_DEADLINE_MS`. */
const LINK_MIN_MS = 10_000;

/**
 * What the check keeps back for after the browser steps, so that the page speed measurement stops in time: the page loads (their own
 * deadline), the link check (its least), the shop pages (their budget) and the report.
 */
const AFTER_BROWSER_RESERVE_MS = FETCH_LIMITS.deadlineMs + LINK_MIN_MS + SHOP_BUDGET_MS + REPORT_RESERVE_MS;

/** The least the HTTP scan of the pages gets, however long the consent states took: with less the start page may miss its deadline and the check answers that the site cannot be reached. */
const MIN_SCAN_MS = 10_000;

/**
 * The time the four consent states share, from the start of the browser steps. Each state may take `STATE_BUDGET_MS` and a slow site uses all of it, which is
 * 108 seconds for four one after another (`ENGINE_CONSENT_PARALLEL=1`): more than the check has before the pages are loaded (the HTTP scan then got 1.8
 * seconds and the page speed none). The window ends where the scan still has `MIN_SCAN_MS` when it starts (`budgetsAfterBrowser`); a state that does not
 * fit is shortened, or not started and reported as not tested for the time (`deadline`), and the page speed measurement takes what is left, as it does by
 * design. States that run at most `CONSENT_PARALLEL_MAX` at once need at most `consentWorstCaseMs` of it, which is below it: none is shortened then.
 */
const CONSENT_WINDOW_MS =
    CHECK_LIMIT_MS - REPORT_RESERVE_MS - Math.ceil((MIN_SCAN_MS * (FETCH_LIMITS.deadlineMs + LINK_MIN_MS + SHOP_BUDGET_MS)) / FETCH_LIMITS.deadlineMs);

export { AFTER_BROWSER_RESERVE_MS, CHECK_LIMIT_MS, CONSENT_WINDOW_MS, LINK_MIN_MS, MIN_SCAN_MS, REPORT_RESERVE_MS };
