import { isOnOtherSite } from "@/lib/site-check/capture/party";
import { openLoggedInTicket } from "@/lib/site-check/login/ticket";
import type { LoggedInScan, LoginSkip } from "@/lib/site-check/login/types";

/**
 * What the checks know of the logged-in step: nothing at all when the site has no login (`undefined`), or one of three things when
 * it has: the service chose not to ask for the login (`skipped`), the step gave a ticket, or it gave none (no browser, too large, the
 * step failed), which counts as a login that could not be made. The checks read only the scan this makes: a scan that did not come never
 * reads as a clean page, it says so and the rules report it as not tested.
 */
interface LoginStepInput {
    /** Set when the service did not ask for the login this time. */
    skipped?: LoginSkip | undefined;
    /** The step's ticket. Missing when the step gave none. */
    ticket?: string | undefined;
}

const NOT_MADE: LoggedInScan = { loggedOut: false, outcome: "unavailable", pages: [] };

/** The scan the rules read, or undefined when the site has no login stored. */
const loggedInScanFromTicket = (secret: string | undefined, origin: string, login: LoginStepInput | undefined, landedUrl: string): LoggedInScan | undefined => {
    if (login === undefined) {
        return undefined;
    }

    if (login.skipped !== undefined) {
        return { ...NOT_MADE, skipped: login.skipped };
    }

    const scan = login.ticket === undefined ? undefined : openLoggedInTicket(secret, login.ticket, { origin });

    // The browser was led to another site than the page loader reached: nothing it read says anything about this one.
    if (scan === undefined || scan.pages.some((entry) => isOnOtherSite(entry.page.url, landedUrl))) {
        return NOT_MADE;
    }

    return scan;
};

export type { LoginStepInput };
export { loggedInScanFromTicket };
