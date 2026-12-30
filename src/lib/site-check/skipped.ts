import * as z from "zod";

import type { NotRunReason } from "@/lib/site-check/http-types";
import { CONSENT_STATES } from "@/lib/site-check/snapshot";

/**
 * What the visitor's page knows and the server does not: why a browser step gave no ticket. A step the server refused
 * (busy, over the visitor's limit, the browser sessions of the day or month used up), whose result was too large for a ticket, whose start page did not load, or whose
 * site asked to be left alone, redirects in a circle, leads to another site or stands guard against automated visits, is reported with that reason; any other missing ticket is "no browser
 * was available". The page sends the reasons along with the last call, the server checks them against a closed list, and the report words them. This module
 * imports no server code, so the page can use it too.
 */

const SKIPPED_REASONS = [
    "budget-exhausted",
    "busy",
    "challenge-page",
    "other-site",
    "rate-limited",
    "redirects",
    "start-page",
    "too-large",
] as const satisfies ReadonlyArray<NotRunReason>;

type SkippedReason = (typeof SKIPPED_REASONS)[number];

/** The browser steps of a check: the four consent states, the accessibility scan and the page speed measurement. */
const BROWSER_STEPS = [...CONSENT_STATES, "accessibility", "performance"] as const;

type BrowserStep = (typeof BROWSER_STEPS)[number];

/** The names a request may use for a consent state or a browser step: the lists above are the only place that names them. */
const consentStateSchema = z.enum(CONSENT_STATES);

const browserStepSchema = z.enum(BROWSER_STEPS);

/** One entry per browser step at most, and no other key. */
const skippedSchema = z.partialRecord(browserStepSchema, z.enum(SKIPPED_REASONS));

type Skipped = Partial<Record<BrowserStep, SkippedReason>>;

/** The tickets of the browser steps that gave one. */
type BrowserTickets = Partial<Record<BrowserStep, string | undefined>>;

/** The reason a browser step failed, from the fixed error code of its server function. Any code this does not know says no browser could be used. */
const reasonOfError = (error: string | undefined): NotRunReason => {
    switch (error) {
        case "budget_exhausted": {
            return "budget-exhausted";
        }
        case "busy": {
            return "busy";
        }
        case "load_failed": {
            return "start-page";
        }
        case "rate_limited": {
            return "rate-limited";
        }
        case "too_large": {
            return "too-large";
        }
        default: {
            return "browser-unavailable";
        }
    }
};

/**
 * Whether the next browser step may be tried after one that failed for this reason. A refusal and a missing browser say the
 * next step would only wait for the same answer; a result that was too large says nothing about the browser. One rule for
 * the page and for the server loop, so they stop in the same cases.
 */
const shouldStopAfter = (reason: NotRunReason): boolean => ["browser-unavailable", "budget-exhausted", "busy", "rate-limited"].includes(reason);

const isSkippedReason = (reason: NotRunReason | undefined): reason is SkippedReason => (SKIPPED_REASONS as ReadonlyArray<string | undefined>).includes(reason);

export type { BrowserStep, BrowserTickets, Skipped, SkippedReason };
export { BROWSER_STEPS, browserStepSchema, consentStateSchema, isSkippedReason, reasonOfError, shouldStopAfter, skippedSchema };
