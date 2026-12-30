/**
 * Erasure of an organisation's data (plan 009, Parts 3e and 14): when an organisation is deleted its shard is emptied.
 * The projection row stays as a tombstone (`saas.syncOrganization`), and the identity records are better-auth's.
 */
import { LunoraError } from "@lunora/errors";

import { internal } from "#lunora/_generated/internal.js";
import type { MutationCtx } from "#lunora/_generated/server.js";
import { v } from "#lunora/_generated/server.js";

import { errorCodeOf } from "./lib/failure.js";

import { orgPrefix, scheduleShotErase } from "./lib/shots.js";
import { rlsInternalMutation } from "./policies/index.js";
import { eraseShardPresence } from "./presence/index.js";
import { eraseShardBuckets } from "./ratelimit/index.js";
import { eraseOrganizationRows } from "./saas/index.js";

const BATCH = 100;

/**
 * Every table sharded by `organizationId` that `eraseOrganization` empties. `tests/unit/privacy.test.ts` fails when the
 * schema gains a sharded table that is not listed here, so a new table cannot be forgotten.
 */
export const ERASED_TABLES = [
    "alert_channels",
    "check_allowance",
    "client_contacts",
    "client_invites",
    "client_reports",
    "clients",
    "finding_states",
    "legal_texts",
    "manual_checks",
    "org_settings",
    "page_changes",
    "page_facts",
    "report_opt_outs",
    "run_reports",
    "runs",
    "saas_activity",
    "saas_projects",
    "site_a11y_pages",
    "site_check_headers",
    "site_inventory",
    "site_links",
    "site_logins",
    "site_pages",
    "sites",
    "statement_answers",
    "terms_acceptances",
    "terms_answers",
] as const;

const eraseOrganizationOnce = async (ctx: MutationCtx, organizationId: string): Promise<{ deleted: number; more: boolean }> => {
    const sites = await ctx.db
        .query("sites")
        .withIndex("byOrgHost", (q) => q.eq("organizationId", organizationId))
        .take(BATCH);

    await Promise.all(sites.flatMap((site) => [site.scheduledJobId, site.recheckJobId, site.reportJobId].filter((jobId) => typeof jobId === "string").map((jobId) => ctx.scheduler.cancel(jobId))));

    // Children before parents, so a half-finished erasure never leaves a run without its site.
    const reports = await ctx.db
        .query("run_reports")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .take(BATCH);

    await Promise.all(reports.map((row) => ctx.db.delete("run_reports", row._id)));

    const runs = await ctx.db
        .query("runs")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .take(BATCH);

    await Promise.all(runs.map((row) => ctx.db.delete("runs", row._id)));

    const pages = await ctx.db
        .query("site_pages")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .take(BATCH);

    await Promise.all(pages.map((row) => ctx.db.delete("site_pages", row._id)));

    const inventory = await ctx.db
        .query("site_inventory")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .take(BATCH);

    await Promise.all(inventory.map((row) => ctx.db.delete("site_inventory", row._id)));

    const a11yPages = await ctx.db
        .query("site_a11y_pages")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .take(BATCH);

    await Promise.all(a11yPages.map((row) => ctx.db.delete("site_a11y_pages", row._id)));

    const links = await ctx.db
        .query("site_links")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .take(BATCH);

    await Promise.all(links.map((row) => ctx.db.delete("site_links", row._id)));

    const states = await ctx.db
        .query("finding_states")
        .withIndex("byOrgAssignee", (q) => q.eq("organizationId", organizationId))
        .take(BATCH);

    await Promise.all(states.map((row) => ctx.db.delete("finding_states", row._id)));

    const claims = await ctx.db
        .query("client_reports")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .take(BATCH);

    await Promise.all(claims.map((row) => ctx.db.delete("client_reports", row._id)));

    const contacts = await ctx.db
        .query("client_contacts")
        .withIndex("byOrgUser", (q) => q.eq("organizationId", organizationId))
        .take(BATCH);

    await Promise.all(contacts.map((row) => ctx.db.delete("client_contacts", row._id)));

    const optOuts = await ctx.db
        .query("report_opt_outs")
        .withIndex("byOrgUser", (q) => q.eq("organizationId", organizationId))
        .take(BATCH);

    await Promise.all(optOuts.map((row) => ctx.db.delete("report_opt_outs", row._id)));

    const invites = await ctx.db
        .query("client_invites")
        .withIndex("byOrgEmail", (q) => q.eq("organizationId", organizationId))
        .take(BATCH);

    await Promise.all(invites.map((row) => ctx.db.delete("client_invites", row._id)));

    const manual = await ctx.db
        .query("manual_checks")
        .withIndex("byOrgTester", (q) => q.eq("organizationId", organizationId))
        .take(BATCH);

    await Promise.all(manual.map((row) => ctx.db.delete("manual_checks", row._id)));

    const statements = await ctx.db
        .query("statement_answers")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .take(BATCH);

    await Promise.all(statements.map((row) => ctx.db.delete("statement_answers", row._id)));

    const channels = await ctx.db
        .query("alert_channels")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .take(BATCH);

    await Promise.all(channels.map((row) => ctx.db.delete("alert_channels", row._id)));

    const allowance = await ctx.db
        .query("check_allowance")
        .withIndex("byOrgMonth", (q) => q.eq("organizationId", organizationId))
        .take(BATCH);

    await Promise.all(allowance.map((row) => ctx.db.delete("check_allowance", row._id)));

    const logins = await ctx.db
        .query("site_logins")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .take(BATCH);

    await Promise.all(logins.map((row) => ctx.db.delete("site_logins", row._id)));

    const checkHeaders = await ctx.db
        .query("site_check_headers")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .take(BATCH);

    await Promise.all(checkHeaders.map((row) => ctx.db.delete("site_check_headers", row._id)));

    const acceptances = await ctx.db
        .query("terms_acceptances")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .take(BATCH);

    await Promise.all(acceptances.map((row) => ctx.db.delete("terms_acceptances", row._id)));

    const termsAnswers = await ctx.db
        .query("terms_answers")
        .withIndex("byOrgVersion", (q) => q.eq("organizationId", organizationId))
        .take(BATCH);

    await Promise.all(termsAnswers.map((row) => ctx.db.delete("terms_answers", row._id)));

    // What the change alerts keep per page and text: the facts, the last versions of the policy and imprint, and the changes found.
    const [facts, texts, changes] = await Promise.all([
        ctx.db
            .query("page_facts")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .take(BATCH),
        ctx.db
            .query("legal_texts")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .take(BATCH),
        ctx.db
            .query("page_changes")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .take(BATCH),
    ]);

    await Promise.all([...facts.map((row) => ctx.db.delete("page_facts", row._id)), ...texts.map((row) => ctx.db.delete("legal_texts", row._id)), ...changes.map((row) => ctx.db.delete("page_changes", row._id))]);
    await Promise.all(sites.map((row) => ctx.db.delete("sites", row._id)));

    // The clients go after the websites that name them and the contacts that belong to them.
    const clients = await ctx.db
        .query("clients")
        .withIndex("byOrgNameKey", (q) => q.eq("organizationId", organizationId))
        .take(BATCH);

    await Promise.all(clients.map((row) => ctx.db.delete("clients", row._id)));

    // The kits' tables are written through the kits. Rate-limit buckets and presence rows have no organisation column; they
    // exist once per shard, so on this shard they hold only this organisation's rows.
    const kits = await Promise.all([eraseOrganizationRows(ctx, organizationId, BATCH), eraseShardBuckets(ctx, BATCH), eraseShardPresence(ctx, BATCH)]);
    const own = [sites, reports, runs, pages, inventory, a11yPages, links, states, claims, contacts, optOuts, clients, invites, manual, statements, channels, allowance, logins, checkHeaders, acceptances, facts, texts, changes];

    let deleted = own.reduce((sum, rows) => sum + rows.length, 0) + kits.reduce((sum, kit) => sum + kit.deleted, 0);
    const more = own.some((rows) => rows.length === BATCH) || kits.some((kit) => kit.more);

    if (!more) {
        // The pictures of the organisation's runs are in the bucket, which a mutation cannot reach: a job empties the organisation's prefix.
        await scheduleShotErase(ctx, organizationId, [orgPrefix(organizationId)]);

        const settings = await ctx.db
            .query("org_settings")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .first();

        if (settings) {
            await ctx.db.delete("org_settings", settings._id);
            deleted += 1;
        }
    } else {
        await ctx.scheduler.runAfter(0, internal.privacy.eraseOrganization, { organizationId }, { shardKey: organizationId });
    }

    return { deleted, more };
};

const MAX_ERASURE_ATTEMPTS = 5;
const ERASURE_RETRY_MS = 60_000;

const eraseWithRetry = async (ctx: MutationCtx, organizationId: string, attempt: number): Promise<{ deleted: number; more: boolean }> => {
    try {
        return await eraseOrganizationOnce(ctx, organizationId);
    } catch (error) {
        ctx.log.error("privacy.erasure_failed", { attempt, error: errorCodeOf(error), organizationId });

        if (attempt >= MAX_ERASURE_ATTEMPTS) {
            throw error;
        }

        await ctx.scheduler.runAfter(ERASURE_RETRY_MS * 2 ** (attempt - 1), internal.privacy.eraseOrganizationAttempt, { attempt: attempt + 1, organizationId }, { shardKey: organizationId });

        return { deleted: 0, more: true };
    }
};

/** Starts the erasure of an organisation's shard; a failed attempt is retried with backoff, at most {@link MAX_ERASURE_ATTEMPTS} attempts in total. */
export const eraseOrganization = rlsInternalMutation.input({ organizationId: v.string() }).mutation(async ({ args: { organizationId }, ctx }): Promise<{ deleted: number; more: boolean }> => {
    if (ctx.shardKey !== organizationId) {
        throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
    }

    return eraseWithRetry(ctx, organizationId, 1);
});

/** One scheduled retry of {@link eraseOrganization}; the attempt number is kept off the public input and accepted from 2 through 5. */
export const eraseOrganizationAttempt = rlsInternalMutation
    .input({ attempt: v.number(), organizationId: v.string() })
    .mutation(async ({ args: { attempt, organizationId }, ctx }): Promise<{ deleted: number; more: boolean }> => {
        if (ctx.shardKey !== organizationId) {
            throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
        }

        if (!Number.isInteger(attempt) || attempt < 2 || attempt > MAX_ERASURE_ATTEMPTS) {
            throw new LunoraError("VALIDATION_ERROR", "attempt must be a whole number from 2 to 5");
        }

        return eraseWithRetry(ctx, organizationId, attempt);
    });
