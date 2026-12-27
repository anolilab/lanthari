/**
 * Guards of the functions that run on the root shard: the billing, trial and referral tables are root-scoped, and an unsharded
 * table exists in every shard, so a call on a tenant's shard would read an empty copy.
 */
import { LunoraError } from "@lunora/errors";

export const ROOT_SHARD = "__root__";

const PLATFORM_ADMIN_ROLES: ReadonlySet<string> = new Set(["admin"]);

/** Whether the `appRole` claim (comma-joined, like every better-auth role) names the platform admin. */
export const isPlatformAdmin = (appRole: string | undefined): boolean => appRole?.split(",").some((role) => PLATFORM_ADMIN_ROLES.has(role.trim())) ?? false;

export const requireRoot = (ctx: { shardKey: string }): void => {
    if (ctx.shardKey !== ROOT_SHARD) {
        throw new LunoraError("FORBIDDEN", "this runs on the root shard — call it without a shardKey");
    }
};

/** The platform admin, on the root shard. Comma-joined roles, like every better-auth role. */
export const requirePlatformAdmin = async (ctx: {
    auth: { getIdentity: () => Promise<{ appRole?: string } | null>; userId?: string | null };
    shardKey: string;
}): Promise<string> => {
    const identity = await ctx.auth.getIdentity();

    if (!identity || !ctx.auth.userId) {
        throw new LunoraError("UNAUTHORIZED", "not signed in");
    }

    if (!isPlatformAdmin(identity.appRole)) {
        throw new LunoraError("FORBIDDEN", "requires the platform admin role");
    }

    requireRoot(ctx);

    return ctx.auth.userId;
};
