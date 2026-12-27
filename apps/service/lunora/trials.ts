/**
 * The 14-day Pro trial of every new organisation (plan 023, step 1).
 *
 * The root shard keeps the truth: one `trials` row per organisation, with the time it ends. The organisation's own shard
 * learns it through `sites.applyTrial` (`org_settings.trialEndsAt`) and derives the plan it is held to from the paid plan and
 * that time at every read (`lib/trial.ts`), so a job that never runs cannot extend a trial. The jobs here only enforce the
 * end (sites over the Free limit are paused, never deleted), write the feed entry and send the two reminders.
 *
 * One trial per organisation, one per owner (a person who already had one for an organisation gets none for another) and one
 * per host (a second organisation with a trial that verifies a host another one verified loses its trial at that moment).
 * Every function here runs on the root shard: an unsharded table exists in every shard, and a copy on a tenant's shard would
 * be empty.
 *
 * A trial's row and the hosts it confirmed are deleted `TRIAL_RETENTION_DAYS` after the trial's end (`prune`); until then they
 * are what gives one trial per person and per host.
 */
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import { internal } from "#lunora/_generated/internal.js";
import type { Doc, MutationCtx } from "#lunora/_generated/server.js";
import { v } from "#lunora/_generated/server.js";

import { countEvent } from "./lib/count-event.js";
import { requirePlatformAdmin, requireRoot, ROOT_SHARD } from "./lib/platform-admin.js";
import { ruleHost } from "./lib/site-address.js";
import { REMINDERS, TRIAL_MS, TRIAL_RETENTION_MS } from "./lib/trial.js";
import { rlsInternalMutation, rlsInternalQuery, rlsMutation, rlsQuery } from "./policies/index.js";
import { byCaller, dbLimiter } from "./ratelimit/index.js";

/** What a deleted account's id is replaced with. Not an id better-auth hands out. */
const DELETED_USER = "deleted-account";
const DAY_MS = 24 * 60 * 60 * 1000;
const END_MARGIN_MS = 60_000;
/** The longest extension the admin can give in one step, and the most trials one admin page asks about. */
const EXTEND_DAYS_MAX = 30;
const ADMIN_PAGE_MAX = 100;
/** The most trials, and the most hosts of one trial, a single `prune` run deletes; a full batch schedules the next run. */
const PRUNE_BATCH = 50;
const PRUNE_HOST_BATCH = 100;

const localeValidator = v.union(v.literal("de"), v.literal("en"));

const limits = { admin: { kind: "token bucket", period: 60_000, rate: 20 } } as const;

const limiter = dbLimiter(limits);

/** Whether the trial was ended before its time or ran out; an extension clears it again. */
const hasEnded = (trial: Pick<Doc<"trials">, "endedAt">): boolean => typeof trial.endedAt === "number";

const trialOf = async (ctx: Pick<MutationCtx, "db">, organizationId: string): Promise<Doc<"trials"> | null> =>
    ctx.db
        .query("trials")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .first();

/**
 * The daily counter `trial_ended` (`lunora/metrics.ts`) means: a trial that began has ended, once. Not again when an admin extends an ended trial and
 * it ends a second time (`endCounted` stays on the row), and not for an organisation that was deleted (its end is nobody's: `pushToShard` pushes nothing
 * for it either). A mutation counts only where it schedules other jobs (`lib/count-event.ts`); the end of a trial of a live organisation always does,
 * through `pushToShard`.
 */
const countEnd = async (ctx: MutationCtx, trial: Doc<"trials">): Promise<void> => {
    if (trial.deletedAt !== undefined || trial.endCounted === true) {
        return;
    }

    await ctx.db.patch("trials", trial._id, { endCounted: true });
    await countEvent(ctx, "trial_ended");
};

/** Tells the organisation's shard where its trial stands. Not for an organisation that is deleted: its shard has nothing to hold. */
const pushToShard = async (
    ctx: MutationCtx,
    trial: Doc<"trials">,
    event?: "ended" | "extended" | "started",
    reason?: "admin" | "expired" | "host",
): Promise<void> => {
    if (trial.deletedAt !== undefined) {
        return;
    }

    await ctx.scheduler.runAfter(
        0,
        internal.sites.applyTrial,
        { event, organizationId: trial.organizationId, reason, trialEndsAt: trial.endsAt, version: trial.updatedAt },
        { shardKey: trial.organizationId },
    );
};

/**
 * Called by the organisation's deletion: nothing is pushed to its erased shard any more. The row itself stays (it holds the
 * owner and the dates, so deleting and creating again does not give another trial) until `prune` deletes it, and its jobs find
 * nothing to do.
 */
export const markDeleted = async (ctx: MutationCtx, organizationId: string): Promise<void> => {
    const trial = await trialOf(ctx, organizationId);

    if (trial && trial.deletedAt === undefined) {
        await ctx.db.patch("trials", trial._id, { deletedAt: ctx.now });
    }
};

/** The jobs of one trial run: its end, and its two reminders that still lie ahead. Each carries the end it was made for. */
const scheduleJobs = async (ctx: MutationCtx, organizationId: string, endsAt: number): Promise<void> => {
    // A minute after the end, like `regrade`: the shard derives the plan with its own clock, which may run a little behind.
    await ctx.scheduler.runAfter(Math.max(0, endsAt - ctx.now) + END_MARGIN_MS, internal.trials.end, { endsAt, organizationId });

    await Promise.all(
        REMINDERS.filter((reminder) => endsAt - reminder.beforeMs > ctx.now).map((reminder) =>
            ctx.scheduler.runAfter(endsAt - reminder.beforeMs - ctx.now, internal.payment.remindTrial, { endsAt, kind: reminder.kind, organizationId }),
        ),
    );
};

/**
 * Starts the trial of a new organisation, unless the organisation or its owner had one. Called once from the organisation's
 * creation. `started` says whether a trial began.
 */
export const start = rlsInternalMutation
    .input({ locale: localeValidator, organizationId: v.string(), userId: v.string() })
    .mutation(async ({ args: { locale, organizationId, userId }, ctx }): Promise<{ started: boolean }> => {
        requireRoot(ctx);

        const [existing, owned] = await Promise.all([
            trialOf(ctx, organizationId),
            ctx.db
                .query("trials")
                .withIndex("byUser", (q) => q.eq("userId", userId))
                .first(),
        ]);

        if (existing || owned) {
            return { started: false };
        }

        const endsAt = ctx.now + TRIAL_MS;
        const id = await ctx.db.insert("trials", { endsAt, locale, organizationId, startsAt: ctx.now, updatedAt: ctx.now, userId });
        const trial = await ctx.db.get("trials", id);

        await scheduleJobs(ctx, organizationId, endsAt);

        if (trial) {
            await pushToShard(ctx, trial, "started");
        }

        // Counted here, after the check above that gives one trial per organisation and per person: a repeated call returned before this line.
        await countEvent(ctx, "trial_started");
        ctx.log.info("trial.started", { organizationId });

        return { started: true };
    });

/**
 * The end job of one trial run. Does nothing when the trial's end has moved since (an extension, an admin's end, the host
 * rule) or it is over already: the plan was derived from the time all along, this only enforces and tells the feed.
 */
export const end = rlsInternalMutation
    .input({ endsAt: v.number(), organizationId: v.string() })
    .mutation(async ({ args: { endsAt, organizationId }, ctx }): Promise<null> => {
        requireRoot(ctx);

        const trial = await trialOf(ctx, organizationId);

        if (!trial || trial.endsAt !== endsAt || hasEnded(trial) || ctx.now < endsAt) {
            return null;
        }

        await ctx.db.patch("trials", trial._id, { endedAt: ctx.now, endedReason: "expired", updatedAt: ctx.now });
        await pushToShard(ctx, { ...trial, endedAt: ctx.now, endedReason: "expired", updatedAt: ctx.now }, "ended", "expired");
        // After the guard above: a trial that is over, or whose end has moved, is not counted again by a repeated job.
        await countEnd(ctx, trial);
        ctx.log.info("trial.ended", { organizationId, reason: "expired" });

        return null;
    });

/** Ends a running trial at once; false when none runs. */
const endNow = async (ctx: MutationCtx, trial: Doc<"trials">, reason: "admin" | "host"): Promise<boolean> => {
    if (hasEnded(trial) || ctx.now >= trial.endsAt) {
        return false;
    }

    const ended = { ...trial, endedAt: ctx.now, endedReason: reason, endsAt: ctx.now, updatedAt: ctx.now };

    await ctx.db.patch("trials", trial._id, { endedAt: ended.endedAt, endedReason: reason, endsAt: ended.endsAt, updatedAt: ended.updatedAt });
    await pushToShard(ctx, ended, "ended", reason);
    await countEnd(ctx, trial);
    ctx.log.info("trial.ended", { organizationId: trial.organizationId, reason });

    return true;
};

/**
 * A site of an organisation with a trial was verified. The first organisation to verify a host keeps it; a second one with a
 * trial that verifies the same host loses its trial at that moment. Called from the organisation's shard when verification
 * succeeds for the first time.
 */
export const noteHost = rlsInternalMutation
    .input({ host: v.string().max(255), organizationId: v.string() })
    .mutation(async ({ args: { host: address, organizationId }, ctx }): Promise<null> => {
        requireRoot(ctx);

        const trial = await trialOf(ctx, organizationId);

        if (!trial) {
            return null;
        }

        // `www.kunde.de` and `kunde.de` are one site to the rule; the site itself keeps the host it was added with.
        const host = ruleHost(address);
        const known = await ctx.db
            .query("trial_hosts")
            .withIndex("byHost", (q) => q.eq("host", host))
            .first();

        if (!known) {
            await ctx.db.insert("trial_hosts", { createdAt: ctx.now, host, organizationId });

            return null;
        }

        if (known.organizationId !== organizationId) {
            await endNow(ctx, trial, "host");
        }

        return null;
    });

/**
 * Takes a deleted account's id off its trial rows. The id only gives one trial per person; once the account is gone a new one
 * has another id, so keeping it would protect nothing. The rows stay for the organisations' dates.
 */
export const forgetUser = rlsInternalMutation.input({ userId: v.string() }).mutation(async ({ args: { userId }, ctx }): Promise<{ cleared: number }> => {
    requireRoot(ctx);

    const rows = await ctx.db
        .query("trials")
        .withIndex("byUser", (q) => q.eq("userId", userId))
        .collect();

    await Promise.all(rows.map((row) => ctx.db.patch("trials", row._id, { userId: DELETED_USER })));

    return { cleared: rows.length };
});

/**
 * Deletes the trials that ended more than `TRIAL_RETENTION_DAYS` ago, with the hosts each one confirmed (the hosts first, so a
 * trial that is left has all of its hosts and none is left without a trial). A trial is judged by `endsAt`, which every end and
 * extension keeps true. Run every night by `lunora/crons.ts`; a batch that was full schedules the next run.
 */
export const prune = rlsInternalMutation.mutation(async ({ ctx }): Promise<{ deleted: number }> => {
    requireRoot(ctx);

    const old = await ctx.db
        .query("trials")
        .withIndex("byEndsAt", (q) => q.lt("endsAt", ctx.now - TRIAL_RETENTION_MS))
        .take(PRUNE_BATCH);
    let more = old.length === PRUNE_BATCH;
    let deleted = 0;

    for (const trial of old) {
        const hosts = await ctx.db
            .query("trial_hosts")
            .withIndex("byOrg", (q) => q.eq("organizationId", trial.organizationId))
            .take(PRUNE_HOST_BATCH);

        await Promise.all(hosts.map((host) => ctx.db.delete("trial_hosts", host._id)));

        if (hosts.length === PRUNE_HOST_BATCH) {
            more = true;
        } else {
            await ctx.db.delete("trials", trial._id);
            deleted += 1;
        }
    }

    if (more) {
        await ctx.scheduler.runAfter(0, internal.trials.prune, {}, { shardKey: ROOT_SHARD });
    }

    if (deleted > 0) {
        ctx.log.info("trial.pruned", { deleted });
    }

    return { deleted };
});

/** The end of the trial while it runs, or null: the seat limit and the reminders read it. */
export const runningEnd = rlsInternalQuery.input({ organizationId: v.string() }).query(async ({ args: { organizationId }, ctx }): Promise<number | null> => {
    requireRoot(ctx);

    const trial = await ctx.db
        .query("trials")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .first();

    return trial && !hasEnded(trial) && ctx.now < trial.endsAt ? trial.endsAt : null;
});

/**
 * What a reminder needs: the trial's language, or null when the reminder no longer applies (its end moved, the trial is over,
 * or the organisation pays: a paid subscription that is not canceled).
 */
export const reminderTarget = rlsInternalQuery
    .input({ endsAt: v.number(), organizationId: v.string() })
    .query(async ({ args: { endsAt, organizationId }, ctx }): Promise<{ locale: "de" | "en" } | null> => {
        requireRoot(ctx);

        const trial = await ctx.db
            .query("trials")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .first();

        if (!trial || trial.endsAt !== endsAt || hasEnded(trial) || ctx.now >= endsAt) {
            return null;
        }

        const subscriptions = await ctx.db
            .query("payment_subscriptions")
            .withIndex("by_reference", (q) => q.eq("referenceId", organizationId))
            .collect();

        return subscriptions.some((subscription) => subscription["state"] !== "canceled") ? null : { locale: trial.locale };
    });

export interface AdminTrial {
    endedAt?: number;
    endedReason?: "admin" | "expired" | "host";
    endsAt: number;
    organizationId: string;
    startsAt: number;
}

/** The trials of the organisations an admin page lists. Platform admin only. */
export const adminTrials = rlsQuery
    .input({ organizationIds: v.array(v.string().max(128)) })
    .query(async ({ args: { organizationIds }, ctx }): Promise<AdminTrial[]> => {
        await requirePlatformAdmin(ctx);

        if (organizationIds.length > ADMIN_PAGE_MAX) {
            throw new LunoraError("VALIDATION_ERROR", `at most ${String(ADMIN_PAGE_MAX)} organizations at a time`);
        }

        const rows = await Promise.all(
            organizationIds.map((organizationId) =>
                ctx.db
                    .query("trials")
                    .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
                    .first(),
            ),
        );

        return rows.flatMap((row) =>
            row
                ? [
                      {
                          ...(typeof row.endedAt === "number" ? { endedAt: row.endedAt } : {}),
                          ...(row.endedReason ? { endedReason: row.endedReason } : {}),
                          endsAt: row.endsAt,
                          organizationId: row.organizationId,
                          startsAt: row.startsAt,
                      },
                  ]
                : [],
        );
    });

/** Ends a running trial now. Platform admin only; the change is in the organisation's feed and the log. */
export const adminEnd = rlsMutation
    .input({ organizationId: v.string().max(128) })
    .use(rateLimit(limiter, "admin", { key: byCaller }))
    .mutation(async ({ args: { organizationId }, ctx }): Promise<{ ended: boolean }> => {
        const adminId = await requirePlatformAdmin(ctx);
        const trial = await trialOf(ctx, organizationId);

        if (!trial) {
            throw new LunoraError("NOT_FOUND", "this organization has no trial");
        }

        const ended = await endNow(ctx, trial, "admin");

        ctx.log.info("trial.admin_ended", { adminId, organizationId });

        return { ended };
    });

/** Adds days to a trial: from its end while it runs, from now when it is over. Platform admin only. */
export const adminExtend = rlsMutation
    .input({ days: v.number(), organizationId: v.string().max(128) })
    .use(rateLimit(limiter, "admin", { key: byCaller }))
    .mutation(async ({ args: { days, organizationId }, ctx }): Promise<{ endsAt: number }> => {
        const adminId = await requirePlatformAdmin(ctx);

        if (!Number.isInteger(days) || days < 1 || days > EXTEND_DAYS_MAX) {
            throw new LunoraError("VALIDATION_ERROR", `days must be a whole number from 1 to ${String(EXTEND_DAYS_MAX)}`);
        }

        const trial = await trialOf(ctx, organizationId);

        if (!trial) {
            throw new LunoraError("NOT_FOUND", "this organization has no trial");
        }

        const running = !hasEnded(trial) && ctx.now < trial.endsAt;
        const endsAt = (running ? trial.endsAt : ctx.now) + days * DAY_MS;

        await ctx.db.patch("trials", trial._id, { endedAt: null, endedReason: null, endsAt, updatedAt: ctx.now });
        await scheduleJobs(ctx, organizationId, endsAt);
        await pushToShard(ctx, { ...trial, endedAt: null, endedReason: null, endsAt, updatedAt: ctx.now }, "extended");
        ctx.log.info("trial.admin_extended", { adminId, days, organizationId });

        return { endsAt };
    });
