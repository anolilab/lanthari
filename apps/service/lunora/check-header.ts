/**
 * The secret header of a verified site (`X-Lanthari-Check`): a value the site's checks send to the site's own host, so its owner can let the
 * check through bot protection with a rule on the header.
 *
 * Where the value is, and for how long: one random value for each site, made here (Web Crypto) the first time an owner or admin asks for it and
 * again when they rotate it. It is sealed at once (`lib/secret-box.ts`, kind `check-header`, the site id as associated data) and only the sealed
 * text is stored, in a table of its own (`site_check_headers`). It is opened by `get` and `rotate` for the person who may manage it, and by a run's
 * action for the engine request (`lib/check-header-run.ts`), and nowhere else. No query, export, MCP tool, API route, activity entry, run or mail
 * returns it, and nothing here puts it into an error text or a log line. Reading it is logged nowhere; rotating it writes a feed entry without it.
 *
 * Owners and admins manage it (`checkHeader.manage`). Only a site whose domain is confirmed has one: for any other the answer is the code
 * `check-header: not-verified`, which the screen words.
 */
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import { internal } from "#lunora/_generated/internal.js";
import type { ActionCtx } from "#lunora/_generated/server.js";
import { action, v } from "#lunora/_generated/server.js";

import { requireAction } from "./authz.js";
import { CHECK_HEADER_NAME, isCheckHeaderValue, newCheckHeaderValue, SEAL_KIND } from "./lib/check-header.js";
import { isSecretBoxAvailable, SECRET_BOX_UNAVAILABLE, SECRET_UNREADABLE, open, seal } from "./lib/secret-box.js";
import { rlsInternalMutation, rlsInternalQuery } from "./policies/index.js";
import { actionRateLimiter, byCaller } from "./ratelimit/index.js";
import { recordActivity } from "./saas/index.js";

const actionLimits = { reveal: { kind: "token bucket", period: 60_000, rate: 30 }, rotate: { kind: "token bucket", period: 60_000, rate: 5 } } as const;
const revealLimit = rateLimit((ctx: ActionCtx) => actionRateLimiter(ctx, actionLimits), "reveal", { key: byCaller });
const rotateLimit = rateLimit((ctx: ActionCtx) => actionRateLimiter(ctx, actionLimits), "rotate", { key: byCaller });

/** What the screen gets: the header to put into a rule, and when the value was made and last replaced. */
export interface CheckHeaderView {
    createdAt: number;
    name: typeof CHECK_HEADER_NAME;
    rotatedAt: number | null;
    value: string;
}

/** The fixed codes a refusal carries (`src/lib/errors.ts` words them): never a text that could carry the value. */
const NOT_VERIFIED = "check-header: not-verified";
const UNREADABLE = "check-header: unreadable";

/** What the stored row says of the site, for `get`, `rotate` and a run: whether the proof is there, and the sealed text if a value is. */
export type CheckHeaderState = { state: "none" | "unverified" } | { createdAt: number; rotatedAt: number | null; sealed: string; state: "stored" };

/**
 * The stored sealed value of a site, only for a site of the organisation whose domain is confirmed. Internal: the sealed text goes to an action
 * only to be opened there. `none` is a verified site with no value yet; `unverified` is a site that is not the organisation's, is gone, or is
 * not verified (the caller cannot tell which).
 */
export const current = rlsInternalQuery.input({ organizationId: v.string(), siteId: v.id("sites") }).query(async ({ args: { organizationId, siteId }, ctx }): Promise<CheckHeaderState> => {
    const site = await ctx.db.get("sites", siteId);

    if (!site || site.organizationId !== organizationId || site.verification.state !== "verified") {
        return { state: "unverified" };
    }

    const row = await ctx.db
        .query("site_check_headers")
        .withIndex("bySite", (q) => q.eq("siteId", siteId))
        .first();

    if (!row || row.organizationId !== organizationId) {
        return { state: "none" };
    }

    return { createdAt: row.createdAt, rotatedAt: row.rotatedAt ?? null, sealed: row.sealed, state: "stored" };
});

/**
 * Stores a sealed value for a site that has none, and answers the row that is stored: when two first calls race, the second finds the first's row
 * and the caller opens that one, never its own candidate. Answers `unverified` where the proof is gone since `current` looked.
 */
export const ensure = rlsInternalMutation
    .input({ createdBy: v.string(), organizationId: v.string(), sealed: v.string().max(2000), siteId: v.id("sites") })
    .mutation(async ({ args, ctx }): Promise<CheckHeaderState> => {
        if (ctx.shardKey !== args.organizationId) {
            throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
        }

        const site = await ctx.db.get("sites", args.siteId);

        if (!site || site.organizationId !== args.organizationId || site.verification.state !== "verified") {
            return { state: "unverified" };
        }

        const existing = await ctx.db
            .query("site_check_headers")
            .withIndex("bySite", (q) => q.eq("siteId", args.siteId))
            .first();

        if (existing) {
            return { createdAt: existing.createdAt, rotatedAt: existing.rotatedAt ?? null, sealed: existing.sealed, state: "stored" };
        }

        await ctx.db.insert("site_check_headers", { createdAt: ctx.now, createdBy: args.createdBy, organizationId: args.organizationId, sealed: args.sealed, siteId: args.siteId });
        // One entry when the value is made, none for a look at it: who and when, never the value.
        await recordActivity(ctx, { action: "check_header.created", actorId: args.createdBy, organizationId: args.organizationId, subjectId: String(args.siteId), subjectType: "site" });

        return { createdAt: ctx.now, rotatedAt: null, sealed: args.sealed, state: "stored" };
    });

/** Replaces the sealed value and writes the feed entry (who, when; never the value). Answers whether it did: `false` where the site is not verified. */
export const replace = rlsInternalMutation
    .input({ actorId: v.string(), organizationId: v.string(), sealed: v.string().max(2000), siteId: v.id("sites") })
    .mutation(async ({ args, ctx }): Promise<{ createdAt: number; rotatedAt: number } | null> => {
        if (ctx.shardKey !== args.organizationId) {
            throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
        }

        const site = await ctx.db.get("sites", args.siteId);

        if (!site || site.organizationId !== args.organizationId || site.verification.state !== "verified") {
            return null;
        }

        const existing = await ctx.db
            .query("site_check_headers")
            .withIndex("bySite", (q) => q.eq("siteId", args.siteId))
            .first();
        let createdAt = ctx.now;

        if (existing) {
            createdAt = existing.createdAt;
            await ctx.db.patch("site_check_headers", existing._id, { rotatedAt: ctx.now, sealed: args.sealed });
        } else {
            await ctx.db.insert("site_check_headers", { createdAt: ctx.now, createdBy: args.actorId, organizationId: args.organizationId, rotatedAt: ctx.now, sealed: args.sealed, siteId: args.siteId });
        }

        await recordActivity(ctx, { action: "check_header.rotated", actorId: args.actorId, organizationId: args.organizationId, subjectId: String(args.siteId), subjectType: "site" });

        return { createdAt, rotatedAt: ctx.now };
    });

/** A fixed message for a seal that failed: only the secret box's own code is told apart; any other error is not rethrown with its text. */
const sealFailure = (error: unknown): LunoraError => new LunoraError("SERVICE_UNAVAILABLE", error instanceof Error && error.message === SECRET_BOX_UNAVAILABLE ? "the check header cannot be stored here yet" : "the check header could not be stored");

/**
 * The site's header and its value, made on the first call. Owners and admins of a site whose domain is confirmed. Not logged: only the ids and a
 * fixed code on a failure.
 */
export const get = action
    .input({ siteId: v.id("sites") })
    .use(revealLimit)
    .action(async ({ args: { siteId }, ctx }): Promise<CheckHeaderView> => {
        const { organizationId, userId } = await requireAction(ctx, "checkHeader.manage");
        let found = await ctx.runQuery(internal.check_header.current, { organizationId, siteId });

        if (found.state === "unverified") {
            throw new LunoraError("UNPROCESSABLE", NOT_VERIFIED);
        }

        if (found.state === "none") {
            if (!(await isSecretBoxAvailable(ctx))) {
                throw new LunoraError("SERVICE_UNAVAILABLE", "the check header cannot be stored here yet");
            }

            let sealed: string;

            try {
                sealed = await seal(ctx, SEAL_KIND, String(siteId), newCheckHeaderValue());
            } catch (error) {
                throw sealFailure(error);
            }

            // The row that is stored decides, not the candidate made here: a second call that came in between wins.
            found = await ctx.runMutation(internal.check_header.ensure, { createdBy: userId, organizationId, sealed, siteId });
        }

        if (found.state !== "stored") {
            throw new LunoraError("UNPROCESSABLE", NOT_VERIFIED);
        }

        const value = await open(ctx, SEAL_KIND, String(siteId), found.sealed);

        if (!isCheckHeaderValue(value)) {
            // The code only: never the sealed text. The owner makes a new value (`rotate`).
            ctx.log.warn(SECRET_UNREADABLE, { subjectId: String(siteId) });

            throw new LunoraError("UNPROCESSABLE", UNREADABLE);
        }

        return { createdAt: found.createdAt, name: CHECK_HEADER_NAME, rotatedAt: found.rotatedAt, value };
    });

/**
 * Replaces the value: the checker sends only the new one from now on. The old one still gets past the site's bot protection until its owner replaces it in
 * the rule, and a run that began before this sends the old one to its end. Writes the feed entry "check header rotated" (who and when, never the value).
 * Answers the value that is stored when this returns, so two admins who rotate at once see the same one. Owners and admins of a site whose domain is confirmed.
 */
export const rotate = action
    .input({ siteId: v.id("sites") })
    .use(rotateLimit)
    .action(async ({ args: { siteId }, ctx }): Promise<CheckHeaderView> => {
        const { organizationId, userId } = await requireAction(ctx, "checkHeader.manage");

        if (!(await isSecretBoxAvailable(ctx))) {
            throw new LunoraError("SERVICE_UNAVAILABLE", "the check header cannot be stored here yet");
        }

        const value = newCheckHeaderValue();
        let sealed: string;

        try {
            sealed = await seal(ctx, SEAL_KIND, String(siteId), value);
        } catch (error) {
            throw sealFailure(error);
        }

        const replaced = await ctx.runMutation(internal.check_header.replace, { actorId: userId, organizationId, sealed, siteId });

        if (replaced === null) {
            throw new LunoraError("UNPROCESSABLE", NOT_VERIFIED);
        }

        ctx.log.info("check_header.rotated", { organizationId, subjectId: String(siteId) });

        // The row as stored now, not the value made here: another rotation may have come in between.
        const stored = await ctx.runQuery(internal.check_header.current, { organizationId, siteId });
        const storedValue = stored.state === "stored" ? await open(ctx, SEAL_KIND, String(siteId), stored.sealed) : undefined;

        if (stored.state !== "stored" || !isCheckHeaderValue(storedValue)) {
            throw new LunoraError("UNPROCESSABLE", UNREADABLE);
        }

        return { createdAt: stored.createdAt, name: CHECK_HEADER_NAME, rotatedAt: stored.rotatedAt, value: storedValue };
    });
