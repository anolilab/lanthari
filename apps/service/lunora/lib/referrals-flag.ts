/**
 * The switch of the referral programme (`REFERRALS_ENABLED`). Off unless the value is `1`.
 *
 * While it is off nothing of the programme runs: no link is handed out, no code is attributed when an organisation is created, no
 * website address is kept for the self-referral check (except of an organisation already in a referral), no payment is booked as a
 * commission, and the pages say nothing of it. What was stored before stays (the erase of an organisation still removes it), a
 * refund still takes back what was booked, and the platform admin's own procedures still read it, so an amount owed to a referrer
 * who stored payout details can be settled. One who has not can enter them only once the programme is on again.
 */
import { LunoraError } from "@lunora/errors";

import { readEnv } from "./env.js";
import { isFlagOn } from "./legal-area.js";

type Context = { env?: Record<string, unknown> | undefined };

export const readReferralsEnabled = async (ctx: Context): Promise<boolean> => isFlagOn(await readEnv(ctx, "REFERRALS_ENABLED"));

/** Refuses the call while the programme is off, as a missing one: a caller cannot tell it from a procedure that does not exist. */
export const requireReferralsEnabled = async (ctx: Context): Promise<void> => {
    if (!(await readReferralsEnabled(ctx))) {
        throw new LunoraError("NOT_FOUND", "the referral programme is not available");
    }
};
