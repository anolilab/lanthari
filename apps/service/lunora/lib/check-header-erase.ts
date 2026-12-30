/**
 * Erases a site's check header. The value is a secret that only skips this site's bot checks and means nothing once the site is gone, so it goes
 * with the site and with the organisation. Losing the proof of ownership does not erase it: the value is not sent while the site is not verified
 * (`check-header.current`), and the owner's rule in their firewall keeps working when the proof is found again.
 */
import type { Id, MutationCtx } from "#lunora/_generated/server.js";

/** Deletes the site's row, if any. No feed entry: the site's own removal is the entry. */
export const eraseCheckHeader = async (ctx: MutationCtx, organizationId: string, siteId: Id<"sites">): Promise<boolean> => {
    const row = await ctx.db
        .query("site_check_headers")
        .withIndex("bySite", (q) => q.eq("siteId", siteId))
        .first();

    if (!row || row.organizationId !== organizationId) {
        return false;
    }

    await ctx.db.delete("site_check_headers", row._id);

    return true;
};
