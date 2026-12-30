/**
 * Cloudflare Turnstile: the bot check in front of the anonymous check. Sign-up, sign-in and password reset go through better-auth's
 * own plugin (`lunora/auth/index.ts`), which shares only `hostnameOf` with this file.
 * `verifyTurnstile` asks Cloudflare whether a widget token is valid and whether it was made on the page of this check; it fails closed
 * (no secret, no token, an error from Cloudflare, a token of another page or widget all mean "not a human").
 */
import { errorCodeOf, logFailure } from "./failure.js";
import { FREE_CHECK_ACTION } from "./turnstile-action";

export const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

interface Answer {
    action?: unknown;
    hostname?: unknown;
    metadata?: { result_with_testing_key?: unknown } | null;
    success?: unknown;
}

/** The hostname of an address such as `BETTER_AUTH_URL`; none when it is missing or no address. */
export const hostnameOf = (address: string | undefined): string | undefined => {
    try {
        return new URL(address ?? "").hostname || undefined;
    } catch {
        return undefined;
    }
};

/**
 * Whether Cloudflare's answer names the free check's widget on our own page. The one exception is the answer to Cloudflare's published test
 * secrets, which carries no action and says so itself: it is what a development stack gets, and no live secret returns it.
 */
const isMadeForTheFreeCheck = (answer: Answer, hostname: string | undefined): boolean =>
    answer.metadata?.result_with_testing_key === true || (hostname !== undefined && answer.hostname === hostname && answer.action === FREE_CHECK_ACTION);

export const verifyTurnstile = async (
    fetchFn: Fetch,
    { hostname, secret }: { hostname: string | undefined; secret: string | undefined },
    token: string | undefined,
    ip: string | undefined,
): Promise<boolean> => {
    if (!secret) {
        logFailure("turnstile.verify_failed", { reason: "missing_secret" });

        return false;
    }

    if (!token || token.length > 2048) {
        return false;
    }

    try {
        const body = new URLSearchParams({ response: token, secret, ...(ip ? { remoteip: ip } : {}) });
        const response = await fetchFn(TURNSTILE_VERIFY_URL, { body, method: "POST", signal: AbortSignal.timeout(5000) });

        if (!response.ok) {
            logFailure("turnstile.verify_failed", { reason: "http", status: response.status });

            return false;
        }

        const answer = (await response.json()) as Answer;

        return answer.success === true && isMadeForTheFreeCheck(answer, hostname);
    } catch (error) {
        logFailure("turnstile.verify_failed", { error: errorCodeOf(error), reason: "network" });

        return false;
    }
};
