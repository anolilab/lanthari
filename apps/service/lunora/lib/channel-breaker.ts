/**
 * What a send came to, and when a destination is given up on. The breaker belongs to one destination (one row of `alert_channels`
 * holds exactly one address), so a dead endpoint of one organisation stops no other.
 */

/** `ok`: delivered. `gone`: the destination no longer exists (404, 410). `rejected`: it refused the message (other 4xx, a redirect, an address we will not send to). `unavailable`: 5xx, a timeout, no answer. */
export type Receipt = "gone" | "ok" | "rejected" | "unavailable";

/** A send that fails this many times in a row, a `gone` counting twice, turns the channel off. */
export const BREAKER_LIMIT = 10;

/** The receipt of an answer status; 0 means no answer was read (`unavailable` when it timed out or failed, `rejected` when the address was refused). */
export const receiptOf = (status: number, reason?: "blocked" | "error" | "timeout"): Receipt => {
    if (status >= 200 && status < 300) {
        return "ok";
    }

    if (status === 404 || status === 410) {
        return "gone";
    }

    if (status === 0) {
        return reason === "blocked" ? "rejected" : "unavailable";
    }

    // Every other 4xx, and a 3xx: none is followed, so a redirecting address never delivers.
    return status < 500 ? "rejected" : "unavailable";
};

const WEIGHT: Readonly<Record<Receipt, number>> = { gone: 2, ok: 0, rejected: 1, unavailable: 1 };

/** The failure count after a send, and whether the channel is now to be turned off. A delivery resets the count. */
export const advanceBreaker = (failures: number, receipt: Receipt): { failures: number; trips: boolean } => {
    const next = receipt === "ok" ? 0 : failures + WEIGHT[receipt];

    return { failures: next, trips: next >= BREAKER_LIMIT };
};
