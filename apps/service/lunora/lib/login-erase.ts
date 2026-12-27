/**
 * Erases a site's login details. Every path that ends the right to hold them goes through here: the owner removes them, the site is
 * removed, the proof of ownership is lost, the plan no longer includes logins. The row holds the sealed password; it never outlives its reason.
 */
import type { Id, MutationCtx } from "#lunora/_generated/server.js";

import { recordActivity } from "../saas/index.js";

export type EraseReason = "downgrade" | "owner" | "site-removed" | "verification-lost";

/** Deletes the site's login row, and records `login.removed` with the reason (no details). Returns whether there was one. */
export const eraseLogin = async (ctx: MutationCtx, organizationId: string, siteId: Id<"sites">, reason: EraseReason, actorId = "system"): Promise<boolean> => {
    const row = await ctx.db
        .query("site_logins")
        .withIndex("bySite", (q) => q.eq("siteId", siteId))
        .first();

    if (!row || row.organizationId !== organizationId) {
        return false;
    }

    await ctx.db.delete("site_logins", row._id);
    await recordActivity(ctx, { action: "login.removed", actorId, meta: { reason }, organizationId, subjectId: String(siteId), subjectType: "site" });
    ctx.log.info("login.removed", { organizationId, reason, subjectId: String(siteId) });

    return true;
};
