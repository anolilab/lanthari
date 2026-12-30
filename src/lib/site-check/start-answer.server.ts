import type { FetchOptions } from "@/lib/site-check/fetch.server";
import { createFetcher } from "@/lib/site-check/fetch.server";

/**
 * The start page, asked for once and alone before any browser opens. A site that answers 429 (or 503 with `Retry-After`) has asked to be left alone, and a start
 * page that redirects in a circle or to another site cannot be read; both are told to the check's ledger (`host-ledger.ts`) by the fetcher, so nothing in this check asks the site
 * again, and the answer says why the browser steps do not run. Without it the first consent state and the page loader asked at the same moment, and every
 * browser step after them. A bot challenge is not an answer to stop on: a real browser may pass it, and the page asked for no pause.
 */

/** What the single request may take: the start page of a slow site (up to 10 seconds) is not worth more of the check's time. */
const START_ANSWER_MS = 10_000;

const askStartPage = async (origin: string, options: FetchOptions = {}): Promise<"other-site" | "rate-limited" | "redirects" | undefined> => {
    const fetcher = createFetcher({ ...options, deadlineMs: START_ANSWER_MS });

    try {
        const outcome = await fetcher.get(`${URL.canParse(origin) ? new URL(origin).origin : origin}/`, "start");

        if (
            "incomplete" in outcome &&
            (outcome.incomplete.reason === "other-site" || outcome.incomplete.reason === "rate-limited" || outcome.incomplete.reason === "redirects")
        ) {
            return outcome.incomplete.reason;
        }

        return undefined;
    } finally {
        fetcher.dispose();
    }
};

export { askStartPage };
