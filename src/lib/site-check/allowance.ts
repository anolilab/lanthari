import * as z from "zod";

import { defineTicket } from "@/lib/site-check/ticket";

/**
 * The allowance a visitor gets once the Turnstile check has passed (`startSiteCheck`). A check makes six calls and a
 * Turnstile token works once, so the token is verified a single time and this sealed ticket stands in for it for the rest of
 * the check. It is a capability for one site and one visitor, not a one-time token: it may be shown to every call of the
 * check, lasts as long as any ticket (15 minutes, the envelope's limit), and a ticket of another kind never opens as one.
 *
 * It is bound to the visitor it was made for: it holds their name (the truncated keyed hash of the client address, see
 * `visitor-key.server.ts`, never the address), and it counts only when the call that shows it comes from the same visitor.
 * Without that, one solved challenge could be handed to any number of addresses, each with a count of its own. The name is
 * encrypted inside the ticket and is not shown to the visitor.
 */

/** The 16 hex characters of `visitorKey`. */
const VISITOR_SHAPE = /^[\da-f]{16}$/;

interface Allowance {
    allowed: true;
    visitor: string;
}

const allowanceTicket = defineTicket<Allowance>({
    cut: (value) => value,
    kind: "allowance",
    shape: z.object({ allowed: z.literal(true), visitor: z.string().trim().regex(VISITOR_SHAPE) }),
});

/** The allowance for one site and one visitor, sealed with the same secret as the other tickets. */
const sealAllowance = (secret: string, origin: string, visitor: string, now?: number): string | undefined =>
    allowanceTicket.seal(secret, origin, { allowed: true, visitor }, now);

interface HasAllowanceOptions {
    now?: number | undefined;
    origin: string;
    /** The name of the visitor of the current call. */
    visitor: string;
}

/**
 * True only for an allowance this server made for this origin and this visitor that has not run out. No reason is told for a
 * refusal: another visitor, another site, an old one and a forged one all look the same.
 */
const hasAllowance = (secret: string | undefined, allowance: string | undefined, { now, origin, visitor }: HasAllowanceOptions): boolean => {
    if (allowance === undefined) {
        return false;
    }

    const opened = allowanceTicket.open(secret, allowance, { now, origin });

    return opened?.allowed === true && opened.visitor === visitor;
};

export { hasAllowance, sealAllowance };
