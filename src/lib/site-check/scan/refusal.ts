import { isChallengePage } from "@/lib/site-check/capture/challenge";
import type { PageResponse } from "@/lib/site-check/http-types";
import { parsedBody } from "@/lib/site-check/scan/html";

/**
 * An answer that says something about the checker, not about the site: a request the site asked to have paused, or the page that stands guard against
 * automated visits. Its headers, its text and its status describe the guard, so no rule may read them as the site's.
 */

/** A 429, or a 503 with `Retry-After`: the site asks to be left alone for a while (RFC 6585, RFC 9110). */
const isRateLimit = ({ headers, status }: Pick<PageResponse, "headers" | "status">): boolean =>
    status === 429 || (status === 503 && headers["retry-after"] !== undefined);

/** The page of a bot challenge, by the capture's own test (`capture/challenge.ts`) on what a plain request sees of it: its headers, status, title and text. */
const isChallengeResponse = (page: PageResponse): boolean => {
    const parsed = parsedBody(page);

    return isChallengePage({ hasMarker: false, headers: page.headers, status: page.status, textLength: parsed.text.length, title: parsed.title ?? "" });
};

/** Why the answer is no page of the site, or undefined when it is one. A rate limit comes first. */
const refusalOf = (page: PageResponse): "challenge-page" | "rate-limited" | undefined => {
    if (isRateLimit(page)) {
        return "rate-limited";
    }

    return isChallengeResponse(page) ? "challenge-page" : undefined;
};

export { isChallengeResponse, isRateLimit, refusalOf };
