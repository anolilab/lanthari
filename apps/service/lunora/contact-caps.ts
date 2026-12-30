/**
 * The caps on an organisation's contacts, which a platform admin can change per organisation (plan 037, step 3).
 *
 * The root shard keeps what the admin set (`contact_caps`, so the admin screen can read it); the organisation's own shard gets it
 * pushed to `org_settings` and checks the caps there, in the same mutation that counts (`lunora/clients.ts`). `null` is the default
 * (`MAX_CONTACTS_PER_CLIENT`, `MAX_CONTACTS_PER_ORGANIZATION`); a number is at most the ceilings of `lib/permissions.ts`, which the reads of
 * contacts and invitations are sized for. A cap set below what an organisation holds already takes nothing away: it only refuses more.
 */
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import { internal } from "#lunora/_generated/internal.js";
import { v } from "#lunora/_generated/server.js";

import { MAX_CONTACT_CAP_PER_CLIENT, MAX_CONTACT_CAP_PER_ORGANIZATION } from "./lib/permissions.js";
import { organizationKnown } from "./lib/organization-known.js";
import { requirePlatformAdmin } from "./lib/platform-admin.js";
import { rlsInternalMutation, rlsMutation, rlsQuery } from "./policies/index.js";
import { byCaller, dbLimiter } from "./ratelimit/index.js";
import { recordActivity } from "./saas/index.js";

const ADMIN_PAGE_MAX = 100;

const limiter = dbLimiter({ admin: { kind: "token bucket", period: 60_000, rate: 20 } } as const);

const cap = v.union(v.number(), v.null());

export interface AdminCaps {
    organizationId: string;
    perClient: number | null;
    perOrganization: number | null;
}

const checked = (value: number | null, ceiling: number, field: string): void => {
    if (value !== null && (!Number.isInteger(value) || value < 1 || value > ceiling)) {
        throw new LunoraError("VALIDATION_ERROR", `${field} must be a whole number from 1 to ${String(ceiling)}, or null for the default`);
    }
};

/** The caps set for the organisations an admin page lists; an organisation with none set is left out. Platform admin only. */
export const adminCaps = rlsQuery
    .input({ organizationIds: v.array(v.string().max(128)) })
    .query(async ({ args: { organizationIds }, ctx }): Promise<AdminCaps[]> => {
        await requirePlatformAdmin(ctx);

        if (organizationIds.length > ADMIN_PAGE_MAX) {
            throw new LunoraError("VALIDATION_ERROR", `at most ${String(ADMIN_PAGE_MAX)} organizations at a time`);
        }

        const rows = await Promise.all(
            organizationIds.map((organizationId) =>
                ctx.db
                    .query("contact_caps")
                    .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
                    .first(),
            ),
        );

        return rows.flatMap((row) => (row ? [{ organizationId: row.organizationId, perClient: row.perClient, perOrganization: row.perOrganization }] : []));
    });

/**
 * Sets the caps of one organisation (`null` for the default) and pushes them to its shard. Platform admin only: an organisation's
 * owner cannot raise their own cap. The change is in the organisation's feed and the log.
 */
export const adminSet = rlsMutation
    .input({ organizationId: v.string().max(128), perClient: cap, perOrganization: cap })
    .use(rateLimit(limiter, "admin", { key: byCaller }))
    .mutation(async ({ args: { organizationId, perClient, perOrganization }, ctx }): Promise<AdminCaps> => {
        const adminId = await requirePlatformAdmin(ctx);

        checked(perClient, MAX_CONTACT_CAP_PER_CLIENT, "perClient");
        checked(perOrganization, MAX_CONTACT_CAP_PER_ORGANIZATION, "perOrganization");

        if (!(await organizationKnown(ctx, organizationId))) {
            throw new LunoraError("NOT_FOUND", "organization not found");
        }

        const row = await ctx.db
            .query("contact_caps")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .first();

        // Strictly above the last push, so a clock that stands still cannot make a newer change look older to the shard.
        // Saving the same values again pushes again: that is how a push that never arrived is repaired.
        const updatedAt = Math.max(ctx.now, (row?.updatedAt ?? 0) + 1);

        if (row) {
            await ctx.db.patch("contact_caps", row._id, { perClient, perOrganization, updatedAt });
        } else {
            // lunora-advisor-exempt owner_field_from_args_not_auth -- a platform admin names the organisation, and its existence was checked above
            await ctx.db.insert("contact_caps", { organizationId, perClient, perOrganization, updatedAt });
        }

        await ctx.scheduler.runAfter(
            0,
            internal.contact_caps.applyCaps,
            { organizationId, perClient, perOrganization, version: updatedAt },
            { shardKey: organizationId },
        );
        ctx.log.info("contact_caps.admin_set", { adminId, organizationId });

        return { organizationId, perClient, perOrganization };
    });

/** Called by the root with the organisation's `shardKey` (a scheduled job): stores the caps where the checks read them. `version` drops a push that lands late. */
export const applyCaps = rlsInternalMutation
    .input({ organizationId: v.string(), perClient: cap, perOrganization: cap, version: v.number() })
    .mutation(async ({ args: { organizationId, perClient, perOrganization, version }, ctx }): Promise<null> => {
        if (ctx.shardKey !== organizationId) {
            throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
        }

        const row = await ctx.db
            .query("org_settings")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .first();

        if (row?.contactCapVersion !== undefined && row.contactCapVersion >= version) {
            return null;
        }

        const caps = { contactCapPerClient: perClient, contactCapPerOrganization: perOrganization, contactCapVersion: version };

        if (row) {
            await ctx.db.patch("org_settings", row._id, caps);
        } else {
            await ctx.db.insert("org_settings", { organizationId, plan: "free", planAsOf: 0, ...caps });
        }

        await recordActivity(ctx, {
            action: "client.caps_changed",
            actorId: "system",
            meta: { perClient, perOrganization },
            organizationId,
            subjectType: "billing",
        });

        return null;
    });
