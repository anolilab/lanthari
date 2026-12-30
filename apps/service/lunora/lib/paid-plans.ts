/**
 * The one switch of the paid plans: `PAID_PLANS_ENABLED=1` puts Pro and Agency on sale. Anything else, and no value, is off: no checkout starts, no new
 * referral link is made, and the pages and mails say that the paid plans come later. What is already paid for or granted (a subscription, a trial) is
 * not touched by it, and neither are the provider's webhook and portal. Turn it on only once `lunora/plans.ts` holds the provider's real product ids.
 */
import { readEnv } from "./env.js";

export const readPaidPlansOnSale = async (ctx: { env?: Record<string, unknown> | undefined }): Promise<boolean> => (await readEnv(ctx, "PAID_PLANS_ENABLED")) === "1";
