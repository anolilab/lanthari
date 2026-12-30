/**
 * The platform admin's way to act on an objection to the free check (`lunora/public-checks.ts`): delete a website's stored results, keep it off the check, or
 * take it off the list again. The functions that do it are internal, which the framework does not let any outside caller reach, so these three actions
 * stand in front of them. Each is for the platform admin on the root shard (`requirePlatformAdmin`) and takes a website's host or address: `example.de`,
 * `www.example.de` and `https://example.de/impressum` are the same website (`lib/check-block.ts`). They hold no `ctx.db` and name no table; the rows are
 * changed by the internal mutations they call. The answer says how many results went and whether the website is now on the list; the log line names the
 * website and the admin, nothing of any visitor.
 *
 * From a shell, with `LUNORA_ADMIN_TOKEN` set (see the README): `lunora run public_check_admin:adminBlockHost --as <admin user id> --claims '{"appRole":"admin"}' --shard __root__ --args '{"host":"example.de"}' --url <worker url>`.
 * The admin area has a form for the same (`src/components/admin/admin-check.tsx`), and under it the list `adminRecent` reads: the websites whose result is still
 * stored, never who checked them.
 */
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import { internal } from "#lunora/_generated/internal.js";
import type { ActionCtx } from "#lunora/_generated/server.js";
import { action, v } from "#lunora/_generated/server.js";

import { bareHostOf } from "./lib/check-block.js";
import { requirePlatformAdmin } from "./lib/platform-admin.js";
import type { RecentCheck } from "./public-checks.js";
import { actionRateLimiter, byCaller } from "./ratelimit/index.js";

const adminLimits = { admin: { kind: "token bucket", period: 60_000, rate: 30 } } as const;
const limit = rateLimit((ctx: ActionCtx) => actionRateLimiter(ctx, adminLimits), "admin", { key: byCaller });

/** What each action answers: the bare host it acted on, how many stored results it deleted, and whether the website is on the block list afterwards. */
export interface CheckAdminResult {
    blocked: boolean;
    deleted: number;
    host: string;
}

/** The website's bare host from what the admin typed, or a refusal. The internal functions take at most 253 characters. */
const hostOf = (input: string): string => {
    const host = bareHostOf(input);

    if (host === undefined || host.length > 253) {
        throw new LunoraError("BAD_REQUEST", "that is not a website's host or address");
    }

    return host;
};

const hostInput = { host: v.string().min(1).max(2048) };

/** Deletes the stored results of a website, in both languages and with or without `www.`. A new check of the website stores a new one unless it is blocked. */
export const adminRemoveHost = action
    .input(hostInput)
    .use(limit)
    .action(async ({ args, ctx }): Promise<CheckAdminResult> => {
        const adminId = await requirePlatformAdmin(ctx);
        const host = hostOf(args.host);
        const { deleted } = await ctx.runMutation(internal.public_checks.removeHost, { host });
        const blocked = await ctx.runQuery(internal.public_checks.blocked, { host });

        ctx.log.info("public_check.admin_remove_host", { adminId, deleted, host });

        return { blocked, deleted, host };
    });

/** Deletes the stored results of a website and puts it on the block list: the free check refuses it from then on. `note` is the operator's own reminder, never shown. */
export const adminBlockHost = action
    .input({ ...hostInput, note: v.optional(v.string().max(500)) })
    .use(limit)
    .action(async ({ args, ctx }): Promise<CheckAdminResult> => {
        const adminId = await requirePlatformAdmin(ctx);
        const host = hostOf(args.host);
        const { deleted } = await ctx.runMutation(internal.public_checks.blockHost, { host, ...(args.note === undefined ? {} : { note: args.note }) });

        ctx.log.info("public_check.admin_block_host", { adminId, deleted, host });

        return { blocked: true, deleted, host };
    });

/** Takes a website off the block list: the free check reads it again. The results `adminBlockHost` deleted stay deleted. */
export const adminUnblockHost = action
    .input(hostInput)
    .use(limit)
    .action(async ({ args, ctx }): Promise<CheckAdminResult> => {
        const adminId = await requirePlatformAdmin(ctx);
        const host = hostOf(args.host);
        const { removed } = await ctx.runMutation(internal.public_checks.unblockHost, { host });

        ctx.log.info("public_check.admin_unblock_host", { adminId, host, removed });

        return { blocked: false, deleted: 0, host };
    });

/** One page of the websites whose result is still stored (at most seven days), newest first; `cursor` is `null` for the first page and in the answer to the last. */
export const adminRecent = action
    .input({ cursor: v.union(v.string().max(500), v.null()) })
    .use(limit)
    .action(async ({ args, ctx }): Promise<{ checks: RecentCheck[]; cursor: string | null }> => {
        await requirePlatformAdmin(ctx);

        return ctx.runQuery(internal.public_checks.recent, args);
    });
