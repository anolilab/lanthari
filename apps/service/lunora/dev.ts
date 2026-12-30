/**
 * Demo data for local development: sites that are already verified, with runs built from real engine reports, so
 * the screens can be looked at and tested without a domain to prove. Refuses to run unless the worker is in
 * development (`WORKER_ENV=development`, which `lunora dev` sets), and only for an owner of the organisation.
 */
import { LunoraError } from "@lunora/errors";

import { internal } from "#lunora/_generated/internal.js";
import type { Id, MutationCtx } from "#lunora/_generated/server.js";
import { v } from "#lunora/_generated/server.js";

import { requireAction } from "./authz.js";
import { insertClient } from "./client-records.js";
import { clientNameKey } from "./lib/client-name.js";
import { reportMonthOf } from "./lib/report-schedule.js";
import { readEnv } from "./lib/env.js";
import { normalizeSiteAddress } from "./lib/site-address.js";
import { rlsMutation } from "./policies/index.js";
import { scheduleNext } from "./runs.js";
import { backdateRunActivity } from "./saas/index.js";

/** The report as the engine would have written it on `at`: its scan date is that day (`JJJJ-MM-TT`). */
const datedReport = (report: string, at: number): string => {
    try {
        return JSON.stringify({ ...(JSON.parse(report) as Record<string, unknown>), scannedOn: new Date(at).toISOString().slice(0, 10) });
    } catch {
        return report;
    }
};

const backdateRun = async (ctx: MutationCtx, runId: Id<"runs">, finishedAt: number): Promise<void> => {
    const run = await ctx.db.get("runs", runId);

    if (!run) {
        return;
    }

    await ctx.db.patch("runs", runId, { finishedAt });

    const site = await ctx.db.get("sites", run.siteId);

    if (site?.lastRun?.runId === runId) {
        await ctx.db.patch("sites", run.siteId, { lastRun: { ...site.lastRun, at: run.startedAt } });
    }

    await backdateRunActivity(ctx, run.organizationId, String(runId), finishedAt);
};

// lunora-advisor-exempt public_mutation_without_ratelimit -- refused unless WORKER_ENV is development, and only for an owner
export const seedDemo = rlsMutation
    .input({
        /** The plan written to the organisation's settings; billing through the dev payment provider overrides it. Default agency. */
        plan: v.optional(v.union(v.literal("free"), v.literal("pro"), v.literal("agency"))),
        sites: v.array(
            v.object({
                address: v.string().max(2048),
                /** The name of the client the website is put under; the client is made when the organisation has none of that name. */
                client: v.optional(v.string().max(120)),
                name: v.string().max(120),
                /** Paused by its owner (a verified site only; an unverified one is paused until verified anyway). */
                paused: v.optional(v.boolean()),
                /** Same-site paths checked on every run, like the ones a user pins. */
                pinned: v.optional(v.array(v.string().max(512))),
                recipients: v.optional(v.array(v.string().max(254))),
                /** Report JSON per run, oldest first. */
                reports: v.array(v.string().max(4 * 1024 * 1024)),
                verified: v.boolean(),
            }),
        ),
    })
    .mutation(async ({ args, ctx }): Promise<{ created: number }> => {
        if ((await readEnv(ctx, "WORKER_ENV")) !== "development") {
            throw new LunoraError("FORBIDDEN", "demo data exists only in development");
        }

        const { organizationId, userId } = await requireAction(ctx, "sites.remove");
        let created = 0;
        const settings = await ctx.db.query("org_settings").withIndex("byOrg", (q) => q.eq("organizationId", organizationId)).first();

        // An agency by default, so several sites and a few runs are within its plan.
        const plan = args.plan ?? "agency";

        if (settings) {
            await ctx.db.patch("org_settings", settings._id, { plan, planAsOf: ctx.now });
        } else {
            await ctx.db.insert("org_settings", { organizationId, plan, planAsOf: ctx.now });
        }

        for (const entry of args.sites) {
            const address = normalizeSiteAddress(entry.address);

            if (!address.ok) {
                throw new LunoraError("VALIDATION_ERROR", `address: ${address.problem}`);
            }

            const exists = await ctx.db
                .query("sites")
                .withIndex("byOrgHost", (q) => q.eq("organizationId", organizationId).eq("host", address.host))
                .first();

            if (exists) {
                continue;
            }

            const label = entry.client ? entry.client : undefined;
            const client = label === undefined ? null : ((await ctx.db.query("clients").withIndex("byOrgNameKey", (q) => q.eq("organizationId", organizationId).eq("nameKey", clientNameKey(label))).first()) ?? (await insertClient(ctx, organizationId, label)));
            const siteId = await ctx.db.insert("sites", {
                address: address.origin,
                cadence: "weekly",
                ...(client === null ? {} : { clientId: client._id }),
                createdAt: ctx.now,
                createdBy: userId,
                host: address.host,
                language: "de",
                minAlertSeverity: "high",
                name: entry.name,
                organizationId,
                pauseReason: entry.verified ? (entry.paused ? "owner" : null) : "verification",
                paused: !entry.verified || entry.paused === true,
                recipients: entry.recipients ?? [],
                verification: entry.verified
                    ? { checkedAt: ctx.now, method: "file", state: "verified", token: `demo-${address.host}`, verifiedAt: ctx.now }
                    : { state: "pending", token: `lanthari-verify-demo-${address.host}` },
            });

            for (const path of new Set(entry.pinned ?? [])) {
                // react-doctor-disable-next-line react-doctor/async-await-in-loop -- demo rows are inserted one by one so the pinned pages keep their order
                await ctx.db.insert("site_pages", { createdAt: ctx.now, organizationId, path, siteId });
            }

            for (const [index, report] of entry.reports.entries()) {
                const startedAt = ctx.now - (entry.reports.length - index) * 7 * 24 * 3_600_000;
                const finishedAt = startedAt + 2 * 60_000;
                const runId = await ctx.db.insert("runs", {
                    findings: [],
                    organizationId,
                    siteId,
                    siteVerified: entry.verified,
                    startedAt,
                    state: "running",
                    trigger: "schedule",
                });

                await ctx.runMutation(internal.runs.finish, { organizationId, report: datedReport(report, startedAt), runId });
                // `finish` stamps the clock; a demo run happened weeks ago, so its finish, the site's last run and the feed
                // entry move back with it, and every screen shows one date for it.
                await backdateRun(ctx, runId, finishedAt);
            }

            created += 1;
        }

        ctx.log.info("dev.seeded", { created });

        return { created };
    });

/*
 * The dev clock: what would otherwise wait for real time, on demand. Development only, owner or admin, like `seedDemo`.
 * The cron (the nightly backup) needs nothing here: Studio's schedule page runs it now (`/__lunora/schedule`). The end of a
 * payment's grace period is a button on the dev payment provider's portal.
 */

const requireDevelopment = async (ctx: { env?: Record<string, unknown> | undefined }): Promise<void> => {
    if ((await readEnv(ctx, "WORKER_ENV")) !== "development") {
        throw new LunoraError("FORBIDDEN", "the dev clock exists only in development");
    }
};

/** Runs a site's scheduled check now, through the real scheduler: the pending job is replaced and the next one follows the cadence. */
// lunora-advisor-exempt public_mutation_without_ratelimit -- refused unless WORKER_ENV is development, and only for an owner
export const runScheduledNow = rlsMutation.input({ siteId: v.id("sites") }).mutation(async ({ args: { siteId }, ctx }): Promise<{ scheduled: boolean }> => {
    await requireDevelopment(ctx);

    const { organizationId } = await requireAction(ctx, "sites.remove");
    const site = await ctx.db.get("sites", siteId);

    if (!site || site.organizationId !== organizationId) {
        throw new LunoraError("NOT_FOUND", "site not found");
    }

    await scheduleNext(ctx, site, 0);
    ctx.log.info("dev.run_scheduled_now", { siteId });

    return { scheduled: true };
});

/**
 * Sends a site's monthly client report now, for a month (default: the one before this Berlin month), through the real job path.
 * Development only, owner or admin, like the rest of the dev clock.
 */
// lunora-advisor-exempt public_mutation_without_ratelimit -- refused unless WORKER_ENV is development, and only for an owner
// lunora-advisor-exempt privileged_fanout_from_public_procedure -- development only, and only an owner or admin of the site's organisation
export const sendClientReportNow = rlsMutation.input({ month: v.optional(v.string().max(7)), siteId: v.id("sites") }).mutation(async ({ args, ctx }): Promise<{ month: string }> => {
    await requireDevelopment(ctx);

    const { organizationId } = await requireAction(ctx, "sites.update");
    const site = await ctx.db.get("sites", args.siteId);

    if (!site || site.organizationId !== organizationId) {
        throw new LunoraError("NOT_FOUND", "site not found");
    }

    const month = args.month ?? reportMonthOf(ctx.now);

    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
        throw new LunoraError("VALIDATION_ERROR", "month: YYYY-MM");
    }

    await ctx.scheduler.runAfter(0, internal.monthly_report.deliver, { month, organizationId, siteId: args.siteId }, { shardKey: organizationId });
    ctx.log.info("dev.client_report_requested", { month, organizationId });

    return { month };
});

/** Moves a site's runs `days` into the past, as if they had run then: the next run prunes what is past the plan's history. */
// lunora-advisor-exempt public_mutation_without_ratelimit -- refused unless WORKER_ENV is development, and only for an owner
export const ageRuns = rlsMutation
    .input({ days: v.number().min(1).max(3650), siteId: v.id("sites") })
    .mutation(async ({ args: { days, siteId }, ctx }): Promise<{ aged: number }> => {
        await requireDevelopment(ctx);

        const { organizationId } = await requireAction(ctx, "sites.remove");
        const site = await ctx.db.get("sites", siteId);

        if (!site || site.organizationId !== organizationId) {
            throw new LunoraError("NOT_FOUND", "site not found");
        }

        const shift = days * 24 * 3_600_000;
        const runs = await ctx.db
            .query("runs")
            .withIndex("bySite", (q) => q.eq("siteId", siteId))
            .take(200);

        await Promise.all(
            runs.map(async (run) =>
                ctx.db.patch("runs", run._id, { startedAt: run.startedAt - shift, ...(run.finishedAt === undefined ? {} : { finishedAt: run.finishedAt - shift }) }),
            ),
        );

        if (site.lastRun) {
            await ctx.db.patch("sites", siteId, { lastRun: { ...site.lastRun, at: site.lastRun.at - shift } });
        }

        ctx.log.info("dev.runs_aged", { aged: runs.length, days, siteId });

        return { aged: runs.length };
    });

/**
 * Marks a site's domain as proven without a proof, so a site a demo account adds can be checked at once. Development only,
 * for whoever may check a proof (owner or admin). It takes the real path a successful proof takes (activity, resume, first
 * check), then drops the weekly re-check, which would find no proof on a demo domain and pause the site again.
 */
// lunora-advisor-exempt public_mutation_without_ratelimit -- refused unless WORKER_ENV is development, and only for an owner or admin
export const skipVerification = rlsMutation.input({ siteId: v.id("sites") }).mutation(async ({ args: { siteId }, ctx }): Promise<{ state: "verified" }> => {
    await requireDevelopment(ctx);

    const { organizationId } = await requireAction(ctx, "verification.check");
    const site = await ctx.db.get("sites", siteId);

    if (!site || site.organizationId !== organizationId) {
        throw new LunoraError("NOT_FOUND", "site not found");
    }

    await ctx.runMutation(internal.sites.recordVerification, { ok: true, organizationId, siteId });

    const after = await ctx.db.get("sites", siteId);

    if (typeof after?.recheckJobId === "string") {
        await ctx.scheduler.cancel(after.recheckJobId);
        await ctx.db.patch("sites", siteId, { recheckJobId: null });
    }

    ctx.log.info("dev.skip_verification", { siteId });

    return { state: "verified" };
});
