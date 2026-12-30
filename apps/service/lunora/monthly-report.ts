/**
 * The monthly report mail for a site's client.
 *
 * A site with the report switched on keeps one pending job (`sites.reportJobId`) that fires on the 1st of each month at 07:00
 * Berlin time. It schedules the next month first, then hands the sending to `deliver`, which decides at send time: the plan, the
 * list (the site's own, else its client's contacts who have not unsubscribed), a finished check in the month. The month comes from the job's own time, never from the clock, and a `(site, month)` row
 * is claimed before anything is sent, so a retried job sends nothing twice. Each recipient's link is signed on its own.
 */
import { LunoraError } from "@lunora/errors";

import { internal } from "#lunora/_generated/internal.js";
import type { Doc, Id, MutationCtx, QueryCtx } from "#lunora/_generated/server.js";
import { internalAction, internalMutation, v } from "#lunora/_generated/server.js";

import { brandingFor } from "./branding.js";
import { clientEmails, userIdOfEmail } from "./lib/client-member.js";
import { clientReportMail } from "./lib/client-report-mail.js";
import type { ClientReportInput } from "./lib/client-report-mail.js";
import { appBaseUrl, readEnv } from "./lib/env.js";
import { failureLoggerOf } from "./lib/failure.js";
import type { Severity } from "./lib/findings.js";
import { changeBetween, judgedOtherSite } from "./lib/findings.js";
import { orgPlan } from "./lib/org-plan.js";
import { MAX_CONTACT_CAP_PER_CLIENT } from "./lib/permissions.js";
import { monthWindow, nextReportAt, reportMonthOf } from "./lib/report-schedule.js";
import { shareUrl } from "./lib/share-url.js";
import type { ListMail } from "./lib/send-once.js";
import { sendOnce } from "./lib/send-once.js";
import { REPORT_PURPOSE, unsubscribeUrl } from "./lib/unsubscribe.js";
import { rlsInternalMutation, rlsInternalQuery } from "./policies/index.js";
import { recordActivity } from "./saas/index.js";

/** How long the link in the mail opens the report. The longest a share link may last. */
const LINK_DAYS = 30;
/** How many open observations the mail names. */
const TOP = 5;
const RANK: Record<Severity, number> = { high: 0, low: 2, medium: 1 };

/**
 * (Re)starts the chain of a site's monthly report: cancels the pending job and, when the report is switched on, schedules the
 * next one at 07:00 on the 1st. Called when the setting changes. Switched off, nothing is pending.
 */
export const syncReportJob = async (ctx: MutationCtx, site: Pick<Doc<"sites">, "_id" | "clientReport" | "organizationId" | "reportJobId">): Promise<void> => {
    if (typeof site.reportJobId === "string") {
        await ctx.scheduler.cancel(site.reportJobId);
    }

    if (site.clientReport?.enabled !== true) {
        await ctx.db.patch("sites", site._id, { reportJobId: null, reportNextAt: null });

        return;
    }

    const at = nextReportAt(ctx.now);
    const jobId = await ctx.scheduler.runAt(at, internal.monthly_report.fire, { at, organizationId: site.organizationId, siteId: site._id }, { shardKey: site.organizationId });

    await ctx.db.patch("sites", site._id, { reportJobId: jobId, reportNextAt: at });
};

/** Cancels a site's pending report job, for a site that is being removed. */
export const cancelReportJob = async (ctx: MutationCtx, site: Pick<Doc<"sites">, "reportJobId">): Promise<void> => {
    if (typeof site.reportJobId === "string") {
        await ctx.scheduler.cancel(site.reportJobId);
    }
};

/**
 * The job of the 1st at 07:00. Schedules the next month before anything else can fail, then starts the sending for the month
 * before the job's own time. A site that was removed, or has the report switched off, ends the chain here.
 */
export const fire = rlsInternalMutation.input({ at: v.number(), organizationId: v.string(), siteId: v.id("sites") }).mutation(async ({ args, ctx }): Promise<null> => {
    if (ctx.shardKey !== args.organizationId) {
        throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
    }

    const site = await ctx.db.get("sites", args.siteId);

    if (!site || site.organizationId !== args.organizationId) {
        return null;
    }

    if (site.clientReport?.enabled !== true) {
        await ctx.db.patch("sites", args.siteId, { reportJobId: null, reportNextAt: null });

        return null;
    }

    const next = nextReportAt(Math.max(args.at, ctx.now));
    const jobId = await ctx.scheduler.runAt(next, internal.monthly_report.fire, { at: next, organizationId: args.organizationId, siteId: args.siteId }, { shardKey: args.organizationId });

    await ctx.db.patch("sites", args.siteId, { reportJobId: jobId, reportNextAt: next });
    await ctx.scheduler.runAfter(0, internal.monthly_report.deliver, { month: reportMonthOf(args.at), organizationId: args.organizationId, siteId: args.siteId }, { shardKey: args.organizationId });

    return null;
});

/** The people of the site's client who get its report: its contacts, less those who unsubscribed from this site. None for a site without a client. */
const reportingContacts = async (ctx: QueryCtx, site: Doc<"sites">): Promise<string[]> => {
    if (site.clientId === undefined || site.clientId === null) {
        return [];
    }

    const { clientId } = site;
    // A platform admin can raise a client's cap up to MAX_CONTACT_CAP_PER_CLIENT, so read that many; the opt-outs are filtered after, not counted in.
    const contacts = (
        await ctx.db
            .query("client_contacts")
            .withIndex("byClientUser", (q) => q.eq("clientId", clientId))
            .take(MAX_CONTACT_CAP_PER_CLIENT)
    ).filter((contact) => contact.organizationId === site.organizationId);

    if (contacts.length === 0) {
        return [];
    }

    const userIds = [...new Set(contacts.map((contact) => contact.userId))];
    const { page } = await ctx.db.report_opt_outs.findMany({ limit: userIds.length, where: { siteId: site._id, userId: { in: userIds } } });
    const optedOut = new Set(page.map((row) => row.userId));

    return contacts.filter((contact) => !optedOut.has(contact.userId)).map((contact) => contact.userId);
};

export interface ReportData {
    agencyName: string | null;
    /** The organisation has set its own branding (a name, a logo or both): the mail then carries nothing of the service's, as the shared report does. */
    unbranded: boolean;
    change: ClientReportInput["change"];
    counts: ClientReportInput["counts"];
    locale: "de" | "en";
    open: ClientReportInput["open"];
    /** Whether the plan has share links; without them the mail carries none. */
    link: boolean;
    /** The client's contacts who have not unsubscribed, when the site lists no addresses of its own; `deliver` turns them into addresses. */
    contactIds: string[];
    /** The site's own list; it wins over the client's contacts. */
    recipients: string[];
    runId: Id<"runs">;
    siteName: string;
}

/**
 * What the mail for one site and month is made of, or `null` when none goes out: the report is off, nobody is left to get it (no
 * list of its own and no contact of its client who still wants it), the plan has no alerts any more, or the site had no finished
 * check in the month.
 */
export const reportData = rlsInternalQuery
    .input({ month: v.string(), organizationId: v.string(), siteId: v.id("sites") })
    .query(async ({ args, ctx }): Promise<ReportData | null> => {
        const taken = await ctx.db
            .query("client_reports")
            .withIndex("bySiteMonth", (q) => q.eq("siteId", args.siteId).eq("month", args.month))
            .first();

        if (taken) {
            return null;
        }

        const site = await ctx.db.get("sites", args.siteId);

        if (!site || site.organizationId !== args.organizationId || site.clientReport?.enabled !== true) {
            return null;
        }

        const { plan } = await orgPlan(ctx, args.organizationId);

        if (!plan.limits.alerts) {
            return null;
        }

        // Contacts are the Agency plan's: it is the plan that can have them, and a downgrade stops the mail to them.
        const contactIds = site.clientReport.recipients.length === 0 && plan.limits.whiteLabel ? await reportingContacts(ctx, site) : [];

        if (site.clientReport.recipients.length === 0 && contactIds.length === 0) {
            return null;
        }

        const { end, start } = monthWindow(args.month);
        const runs = await ctx.db
            .query("runs")
            .withIndex("bySite", (q) => q.eq("siteId", args.siteId).gte("startedAt", start).lt("startedAt", end))
            .order("desc")
            .take(100);
        // A check that judged nothing (its address led to another website) says nothing about the month: no report is made from it.
        // Nor is one from before that was refused, which judged the pages of another website.
        const latest = runs.find((run) => (run.state === "complete" || run.state === "partial") && run.counts !== undefined && run.notJudged !== true && !judgedOtherSite(run.findings, site.host));

        if (!latest?.counts) {
            return null;
        }

        const states = await ctx.db
            .query("finding_states")
            .withIndex("bySiteAnchor", (q) => q.eq("siteId", args.siteId))
            .take(500);
        const closed = new Set(states.filter((row) => row.organizationId === args.organizationId && row.status !== "open").map((row) => row.anchor));
        const open = latest.findings
            .filter((finding) => !closed.has(finding.key))
            .sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.title.localeCompare(b.title))
            .slice(0, TOP)
            .map((finding) => ({ severity: finding.severity, title: finding.title }));

        // "Since the previous report" is the run the previous report was made from; none, or one that was pruned, leaves it out.
        const before = await ctx.db
            .query("client_reports")
            .withIndex("bySiteMonth", (q) => q.eq("siteId", args.siteId).lt("month", args.month))
            .order("desc")
            .take(1);
        const previous = before[0]?.sentAt === undefined ? null : await ctx.db.get("runs", before[0].runId);
        let change: ReportData["change"];

        if (previous && previous.rulesVersion !== undefined && latest.rulesVersion !== undefined) {
            // A finding closed in between because its rule no longer applies to the site (its legal area changed) is gone, but not fixed.
            const between = await ctx.db
                .query("runs")
                .withIndex("bySite", (q) => q.eq("siteId", args.siteId).gt("startedAt", previous.startedAt).lte("startedAt", latest.startedAt))
                .take(200);
            const diff = changeBetween({ findings: previous.findings, rulesVersion: previous.rulesVersion }, { findings: latest.findings, rulesVersion: latest.rulesVersion }, new Set(between.flatMap((run) => run.diff?.noLongerApplies ?? [])));

            change = diff.rulesChanged ? "rules" : { fixed: diff.fixed.length, fresh: diff.new.length };
        }

        const branding = await brandingFor(ctx, args.organizationId);

        return {
            agencyName: branding?.name ?? null,
            unbranded: branding !== null,
            change,
            contactIds,
            counts: latest.counts,
            link: plan.limits.whiteLabel,
            locale: site.language,
            open,
            recipients: site.clientReport.recipients,
            runId: latest._id,
            siteName: site.name,
        };
    });

/** Takes the right to send the report of this month; false when an earlier delivery already did. */
export const claim = rlsInternalMutation
    .input({ month: v.string(), organizationId: v.string(), runId: v.id("runs"), siteId: v.id("sites") })
    .mutation(async ({ args, ctx }): Promise<boolean> => {
        const taken = await ctx.db
            .query("client_reports")
            .withIndex("bySiteMonth", (q) => q.eq("siteId", args.siteId).eq("month", args.month))
            .first();

        if (taken) {
            return false;
        }

        await ctx.db.insert("client_reports", { claimedAt: ctx.now, month: args.month, organizationId: args.organizationId, runId: args.runId, siteId: args.siteId });

        return true;
    });

/** Gives the claim back when nothing went out, so the retry of the job can send. A claim that sent something stays. */
export const release = rlsInternalMutation.input({ month: v.string(), organizationId: v.string(), siteId: v.id("sites") }).mutation(async ({ args, ctx }): Promise<null> => {
    const row = await ctx.db
        .query("client_reports")
        .withIndex("bySiteMonth", (q) => q.eq("siteId", args.siteId).eq("month", args.month))
        .first();

    if (row && row.organizationId === args.organizationId && row.sentAt === undefined) {
        await ctx.db.delete("client_reports", row._id);
    }

    return null;
});

/** Records that the report went out, to how many people. */
export const markSent = rlsInternalMutation.input({ month: v.string(), organizationId: v.string(), recipients: v.number(), siteId: v.id("sites") }).mutation(async ({ args, ctx }): Promise<null> => {
    const row = await ctx.db
        .query("client_reports")
        .withIndex("bySiteMonth", (q) => q.eq("siteId", args.siteId).eq("month", args.month))
        .first();

    if (row && row.organizationId === args.organizationId) {
        await ctx.db.patch("client_reports", row._id, { recipients: args.recipients, sentAt: ctx.now });
    }

    return null;
});

/** Sends the report of one site for one month. Idempotent: the claim is taken first, and a second delivery sends nothing. */
export const deliver = internalAction
    .input({ month: v.string(), organizationId: v.string(), siteId: v.id("sites") })
    .action(async ({ args, ctx }): Promise<{ sent: number }> => {
        if (ctx.shardKey !== args.organizationId) {
            throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
        }

        const data = await ctx.runQuery(internal.monthly_report.reportData, args);

        if (data === null) {
            return { sent: 0 };
        }

        // Resolved before the claim: a client whose contacts all left would otherwise claim the month and record a report nobody got.
        const emails = data.recipients.length > 0 ? data.recipients : await clientEmails(args.organizationId, data.contactIds);

        if (emails.length === 0) {
            return { sent: 0 };
        }

        const secret = (await readEnv(ctx, "BETTER_AUTH_SECRET")) ?? "";
        const appUrl = await appBaseUrl(ctx);
        const { claimed, sent } = await sendOnce(
            {
                claim: async () => ctx.runMutation(internal.monthly_report.claim, { ...args, runId: data.runId }),
                log: failureLoggerOf(ctx.log),
                release: async () => {
                    await ctx.runMutation(internal.monthly_report.release, args);
                },
                send: async ({ headers, html, subject, text, to }: ListMail & { to: string }) => {
                    await ctx.runAction(internal.mail.sendEmail, { headers, ...(html === undefined ? {} : { html }), subject, text, to });
                },
            },
            args.month,
            async () => {
                // No link on a plan without share links. The link is made once for the mail, valid 30 days from now.
                const allowed = data.link && (await ctx.runQuery(internal.runs.shareAllowed, { organizationId: args.organizationId, runId: data.runId }));

                return { emails, reportUrl: allowed ? (await shareUrl(ctx, args.organizationId, String(data.runId), LINK_DAYS)).url : undefined };
            },
            async ({ reportUrl }, to) => {
                const unsubscribeLink = await unsubscribeUrl(secret, appUrl, REPORT_PURPOSE, { e: to, l: data.locale, o: args.organizationId, s: String(args.siteId) });
                const mail = clientReportMail({
                    agencyName: data.agencyName,
                    unbranded: data.unbranded,
                    change: data.change,
                    counts: data.counts,
                    locale: data.locale,
                    month: args.month,
                    open: data.open,
                    reportUrl,
                    siteName: data.siteName,
                    unsubscribeUrl: unsubscribeLink,
                });

                return { ...mail, headers: { "List-Unsubscribe": `<${unsubscribeLink}>` } };
            },
        );

        if (!claimed) {
            return { sent: 0 };
        }

        await ctx.runMutation(internal.monthly_report.markSent, { ...args, recipients: sent });
        await ctx.runMutation(internal.activity.recordSystem, { action: "report.mailed", month: args.month, organizationId: args.organizationId, recipients: sent, siteId: String(args.siteId) });

        return { sent };
    });

/**
 * Takes one address off a site's client report. Called from the signed link, already verified. An address on the site's own list
 * leaves it, and the report goes off when that was the last one: the agency chose those addresses, not the client's contacts.
 * `userId`, the person behind the address when the action found one, is recorded as an opt-out when they are a contact of the
 * site's client, so the report no longer reaches them as one. The site's own list is not checked against the opt-outs: an address
 * the agency lists itself is mailed.
 */
export const unsubscribe = rlsInternalMutation
    .input({ email: v.string(), organizationId: v.string(), siteId: v.id("sites"), userId: v.optional(v.string()) })
    .mutation(async ({ args, ctx }): Promise<boolean> => {
        if (ctx.shardKey !== args.organizationId) {
            throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
        }

        const site = await ctx.db.get("sites", args.siteId);

        if (!site || site.organizationId !== args.organizationId) {
            return false;
        }

        const listed = site.clientReport?.recipients.includes(args.email) === true;
        const { clientId } = site;
        const { userId } = args;
        let opted = false;

        if (userId !== undefined && clientId !== undefined && clientId !== null) {
            const [contact, known] = await Promise.all([
                ctx.db
                    .query("client_contacts")
                    .withIndex("byClientUser", (q) => q.eq("clientId", clientId).eq("userId", userId))
                    .first(),
                ctx.db
                    .query("report_opt_outs")
                    .withIndex("bySiteUser", (q) => q.eq("siteId", args.siteId).eq("userId", userId))
                    .first(),
            ]);

            if (contact !== null && contact.organizationId === args.organizationId && known === null) {
                await ctx.db.insert("report_opt_outs", { createdAt: ctx.now, organizationId: args.organizationId, siteId: args.siteId, userId });
                opted = true;
            }
        }

        if (!listed && !opted) {
            return false;
        }

        if (site.clientReport !== undefined && listed) {
            const recipients = site.clientReport.recipients.filter((entry) => entry !== args.email);
            const clientReport = { enabled: site.clientReport.enabled && recipients.length > 0, recipients };

            await ctx.db.patch("sites", args.siteId, { clientReport });

            if (clientReport.enabled !== site.clientReport.enabled) {
                await syncReportJob(ctx, { ...site, clientReport });
            }
        }

        await recordActivity(ctx, { action: "report.unsubscribed", actorId: "recipient", organizationId: args.organizationId, subjectId: String(args.siteId), subjectType: "site" });

        return true;
    });

/**
 * The step between the link and `unsubscribe`: the address is looked up in better-auth, which only an action can read, so the
 * mutation can tell whether it belongs to a contact.
 */
export const resolveUnsubscribe = internalAction.input({ email: v.string(), organizationId: v.string(), siteId: v.id("sites") }).action(async ({ args, ctx }): Promise<null> => {
    if (ctx.shardKey !== args.organizationId) {
        throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
    }

    const userId = await userIdOfEmail(args.email);

    await ctx.runMutation(internal.monthly_report.unsubscribe, { ...args, ...(userId === null ? {} : { userId }) });

    return null;
});

/** The link's way onto a shard, as for the alerts: the anonymous route runs on the root, which hands the removal to the scheduler. */
export const requestUnsubscribe = internalMutation.input({ email: v.string(), organizationId: v.string(), siteId: v.string() }).mutation(async ({ args, ctx }): Promise<null> => {
    await ctx.scheduler.runAfter(0, internal.monthly_report.resolveUnsubscribe, { email: args.email, organizationId: args.organizationId, siteId: args.siteId as never }, { shardKey: args.organizationId });

    return null;
});
