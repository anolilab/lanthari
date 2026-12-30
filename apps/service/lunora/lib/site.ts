import { LunoraError } from "@lunora/errors";

import type { Doc, Id, QueryCtx } from "#lunora/_generated/server.js";

/** The site, when it belongs to the organisation; `NOT_FOUND` otherwise, so a caller cannot tell another organisation's site from none. */
export const siteOf = async (ctx: QueryCtx, siteId: Id<"sites">, organizationId: string): Promise<Doc<"sites">> => {
    const site = await ctx.db.get("sites", siteId);

    if (!site || site.organizationId !== organizationId) {
        throw new LunoraError("NOT_FOUND", "site not found");
    }

    return site;
};
