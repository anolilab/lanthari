import { isOnOtherSite } from "@/lib/site-check/capture/party";
import type { StateResult } from "@/lib/site-check/capture/state-result";
import { consentCaptureOf, notTested } from "@/lib/site-check/capture/state-result";
import { openTicket } from "@/lib/site-check/capture/ticket";
import type { BrowserTickets, Skipped } from "@/lib/site-check/skipped";
import type { ConsentCapture, ConsentState } from "@/lib/site-check/snapshot";
import { CONSENT_STATES } from "@/lib/site-check/snapshot";

/**
 * Puts the tickets a visitor's page sends back together into what the consent rules read. A state without a ticket is
 * reported as not tested, never as a state without findings: with the reason the page gave for it (`skipped`: busy, over
 * the limit, too large), else because no browser was available. So is a state with a ticket this server did not make for
 * this site, and a state whose browser landed on another site than the page loader did.
 */

const didLandElsewhere = (result: StateResult, landedUrl: string): boolean => {
    const first = result.capture.status === "captured" ? result.capture.snapshots[0] : undefined;

    return first !== undefined && isOnOtherSite(first.url, landedUrl);
};

const consentCaptureFromTickets = (
    secret: string | undefined,
    origin: string,
    tickets: BrowserTickets,
    landedUrl: string,
    skipped: Skipped = {},
): ConsentCapture => {
    const opened: Partial<Record<ConsentState, StateResult | undefined>> = {};

    for (const state of CONSENT_STATES) {
        const ticket = tickets[state];
        const reason = skipped[state];

        if (ticket === undefined) {
            opened[state] = reason === undefined ? undefined : notTested(state, reason);
        } else {
            const result = openTicket(secret, ticket, { origin, state });

            opened[state] = result && didLandElsewhere(result, landedUrl) ? notTested(state, "site-differs") : result;
        }
    }

    return consentCaptureOf(origin, opened);
};

export default consentCaptureFromTickets;
