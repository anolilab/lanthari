/**
 * Alerts after a run (plan 009, Part 9).
 *
 * `runs.finish` / `runs.fail` put a message on `alertQueue` when something is worth a mail; the queue consumer calls
 * `deliver` on the site's shard. One mail per run per recipient, no mail when nothing is new, no mail for a rules-version
 * change, and a failed run notices once, not once per retry or per day.
 */
import { LunoraError } from "@lunora/errors";

import { internal } from "#lunora/_generated/internal.js";
import { internalAction, internalMutation, v } from "#lunora/_generated/server.js";

import { deliverToChannels } from "./alert-channels.js";
import { changesOfRun } from "./changes.js";
import { failedMail, findingsMail } from "./lib/alert-mail.js";
import type { AlertChange } from "./lib/change-text.js";
import { appBaseUrl, readEnv } from "./lib/env.js";
import { failureLoggerOf } from "./lib/failure.js";
import { ignoredAnchors } from "./findings.js";
import { atLeast } from "./lib/findings.js";
import { previousRun } from "./lib/settle-site.js";
import type { StoredFinding } from "./lib/findings.js";
import type { ListMail } from "./lib/send-once.js";
import { sendOnce } from "./lib/send-once.js";
import { PURPOSE, unsubscribeUrl } from "./lib/unsubscribe.js";
import { orgPlan } from "./lib/org-plan.js";
import { rlsInternalMutation, rlsInternalQuery } from "./policies/index.js";
import { recordActivity } from "./saas/index.js";

/** Whether a run's alert was claimed. `release` stores `null`, which is unclaimed: a retry must be able to take it again. */
const isClaimed = (alertedAt: number | null | undefined): boolean => alertedAt !== undefined && alertedAt !== null;

export const deliverData = rlsInternalQuery
    .input({ kind: v.optional(v.union(v.literal("failed"), v.literal("findings"))), organizationId: v.string(), runId: v.id("runs") })
    .query(
        async ({
            args: { kind, organizationId, runId },
            ctx,
        }): Promise<{ alerted: boolean; changes: AlertChange[]; channelsAlerted: boolean; findings: StoredFinding[]; firstRead: string[]; host: string; locale: "de" | "en"; name: string; recipients: string[]; siteId: string; state: string } | null> => {
            const run = await ctx.db.get("runs", runId);

            if (!run || run.organizationId !== organizationId) {
                return null;
            }

            const [site, { plan }] = await Promise.all([ctx.db.get("sites", run.siteId), orgPlan(ctx, organizationId)]);

            // Alerts are part of the plan at send time too: a downgrade between the run and the mail stops it.
            if (!site || !plan.limits.alerts) {
                return null;
            }

            const alerted = isClaimed(run.alertedAt);
            const channelsAlerted = run.channelsAlertedAt !== undefined;
            const base = {
                alerted,
                channelsAlerted,
                host: site.host,
                locale: site.language,
                name: site.name,
                recipients: site.recipients,
                siteId: String(site._id),
                state: run.state,
            };

            // A failed alert has no findings or changes to show, and a fully claimed alert has nothing left to send.
            if (kind === "failed" || (alerted && channelsAlerted)) {
                return { ...base, changes: [], findings: [], firstRead: [] };
            }

            const [previous, changes] = await Promise.all([previousRun(ctx, run), changesOfRun(ctx, runId)]);
            const newKeys = run.diff?.new ?? [];

            // What the customer marked ignored or a false positive does not mail again when it comes back.
            const ignored = newKeys.length === 0 ? new Set<string>() : await ignoredAnchors(ctx, organizationId, run.siteId);
            const fresh = new Set(newKeys.filter((key) => !ignored.has(key)));
            // The first check of a site is the baseline and a change of rules may show what the site did not just get; a check that only found
            // changed pages is alerted all the same, so what its findings say as news is left out here, as `runs.finish` leaves it out.
            const isBaseline = previous === undefined || run.diff?.rulesChanged === true;
            const findings = isBaseline ? [] : run.findings.filter((finding) => fresh.has(finding.key) && atLeast(finding.severity, site.minAlertSeverity));
            const named = new Set(findings.map((finding) => finding.key));

            return {
                ...base,
                changes,
                findings,
                // The findings among them that come from a page read for the first time: the mail says so, so they do not read as a regression.
                firstRead: (run.diff?.firstRead ?? []).filter((key) => named.has(key)),
            };
        },
    );

/** Takes the right to send this run's mail; false when an earlier delivery already did. */
export const claim = rlsInternalMutation.input({ organizationId: v.string(), runId: v.id("runs") }).mutation(async ({ args, ctx }): Promise<boolean> => {
    const run = await ctx.db.get("runs", args.runId);

    if (!run || run.organizationId !== args.organizationId || isClaimed(run.alertedAt)) {
        return false;
    }

    await ctx.db.patch("runs", args.runId, { alertedAt: ctx.now });

    return true;
});

/**
 * Takes the right to send this run's alert to the channels; false when an earlier delivery already did. Not given back: whatever the
 * mail does, the channels get the alert once.
 */
export const claimChannels = rlsInternalMutation.input({ organizationId: v.string(), runId: v.id("runs") }).mutation(async ({ args, ctx }): Promise<boolean> => {
    const run = await ctx.db.get("runs", args.runId);

    if (!run || run.organizationId !== args.organizationId || run.channelsAlertedAt !== undefined) {
        return false;
    }

    await ctx.db.patch("runs", args.runId, { channelsAlertedAt: ctx.now });

    return true;
});

export const release = rlsInternalMutation.input({ organizationId: v.string(), runId: v.id("runs") }).mutation(async ({ args, ctx }): Promise<null> => {
    const run = await ctx.db.get("runs", args.runId);

    if (run && run.organizationId === args.organizationId) {
        await ctx.db.patch("runs", args.runId, { alertedAt: null });
    }

    return null;
});

export const deliver = internalAction
    .input({ kind: v.union(v.literal("failed"), v.literal("findings")), organizationId: v.string(), runId: v.id("runs"), siteId: v.string() })
    .action(async ({ args, ctx }): Promise<{ sent: number }> => {
        if (ctx.shardKey !== args.organizationId) {
            throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
        }

        const data = await ctx.runQuery(internal.alerts.deliverData, { kind: args.kind, organizationId: args.organizationId, runId: args.runId });

        if (data === null || (data.alerted && data.channelsAlerted) || (args.kind === "findings" && data.findings.length === 0 && data.changes.length === 0)) {
            return { sent: 0 };
        }

        const channels = await ctx.runQuery(internal.alert_channels.forAlert, { organizationId: args.organizationId, siteId: args.siteId });
        const mailPending = data.recipients.length > 0 && !data.alerted;
        const channelsPending = channels.length > 0 && !data.channelsAlerted;

        if (!mailPending && !channelsPending) {
            return { sent: 0 };
        }

        const secret = (await readEnv(ctx, "BETTER_AUTH_SECRET")) ?? "";
        const appUrl = await appBaseUrl(ctx);
        const { organizationId, runId } = args;
        const changesUrl = `${appUrl}/sites/${data.siteId}/changes`;
        let mailed = 0;
        let mailError: unknown;

        // The mail and the channels each have their own claim: a mail that fails is retried alone, and does not hold the channels back.
        if (mailPending) {
            try {
                await sendOnce(
                    {
                        claim: async () => ctx.runMutation(internal.alerts.claim, { organizationId, runId }),
                        log: failureLoggerOf(ctx.log),
                        release: async () => {
                            // Nothing went out: give the claim back so the queue's retry can send.
                            await ctx.runMutation(internal.alerts.release, { organizationId, runId });
                        },
                        send: async ({ headers, html, subject, text, to }: ListMail & { to: string }) => {
                            await ctx.runAction(internal.mail.sendEmail, { headers, ...(html === undefined ? {} : { html }), subject, text, to });
                            mailed += 1;
                        },
                    },
                    String(runId),
                    async () => ({ emails: data.recipients }),
                    async (_context, to) => {
                        const unsubscribeLink = await unsubscribeUrl(secret, appUrl, PURPOSE, { e: to, l: data.locale, o: organizationId, s: data.siteId });
                        const input = { locale: data.locale, reportUrl: `${appUrl}/sites/${data.siteId}`, siteName: data.name, unsubscribeUrl: unsubscribeLink };
                        const mail = args.kind === "failed" ? failedMail(input) : findingsMail({ ...input, changes: data.changes, changesUrl, findings: data.findings, firstRead: new Set(data.firstRead) });

                        return { ...mail, headers: { "List-Unsubscribe": `<${unsubscribeLink}>` } };
                    },
                );
            } catch (error) {
                // Raised after the channels: with nothing sent the claim is back and the retry sends the mail; with some sent it stays and the retry sends nothing.
                mailError = error;
            }
        }

        if (channelsPending && (await ctx.runMutation(internal.alerts.claimChannels, { organizationId, runId }))) {
            const delivered = await deliverToChannels(ctx, {
                channels,
                message: {
                    ...(args.kind === "failed" ? {} : { changes: data.changes, changesUrl }),
                    event: args.kind === "failed" ? "run.failed" : data.findings.length > 0 ? "findings.new" : "page.changed",
                    findings: args.kind === "failed" ? [] : data.findings.map((finding) => ({ page: finding.page, ruleId: finding.ruleId, severity: finding.severity, title: finding.title })),
                    host: data.host,
                    locale: data.locale,
                    reportUrl: `${appUrl}/sites/${data.siteId}/runs/${String(runId)}`,
                    runId: String(runId),
                    siteId: data.siteId,
                    siteName: data.name,
                },
                organizationId,
            });

            await Promise.all(delivered.map(async (channel) => ctx.runMutation(internal.activity.recordSystem, { action: "alert.sent", channel, kind: args.kind, organizationId, runId: String(runId), siteId: args.siteId })));
        }

        if (mailed > 0) {
            await ctx.runMutation(internal.activity.recordSystem, { action: "alert.sent", kind: args.kind, organizationId: args.organizationId, recipients: mailed, runId: String(args.runId), siteId: args.siteId });
        }

        if (mailError !== undefined) {
            throw mailError;
        }

        return { sent: mailed };
    });

/** Removes one address from a site's alert recipients. Called from the signed unsubscribe link, already verified. */
export const unsubscribe = rlsInternalMutation.input({ email: v.string(), organizationId: v.string(), siteId: v.id("sites") }).mutation(async ({ args, ctx }): Promise<boolean> => {
    if (ctx.shardKey !== args.organizationId) {
        throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
    }

    const site = await ctx.db.get("sites", args.siteId);

    if (!site || site.organizationId !== args.organizationId || !site.recipients.includes(args.email)) {
        return false;
    }

    await ctx.db.patch("sites", args.siteId, { recipients: site.recipients.filter((entry) => entry !== args.email) });
    await recordActivity(ctx, {
        action: "alerts.unsubscribed",
        actorId: "recipient",
        organizationId: args.organizationId,
        subjectId: String(args.siteId),
        subjectType: "site",
    });

    return true;
});

/**
 * The unsubscribe link's way onto a shard. An anonymous HTTP route may run root functions but is refused on an organisation's
 * shard, and the scheduler is not; so the route calls this on the root, which hands the removal to the scheduler.
 */
export const requestUnsubscribe = internalMutation.input({ email: v.string(), organizationId: v.string(), siteId: v.string() }).mutation(async ({ args, ctx }): Promise<null> => {
    await ctx.scheduler.runAfter(0, internal.alerts.unsubscribe, { email: args.email, organizationId: args.organizationId, siteId: args.siteId as never }, { shardKey: args.organizationId });

    return null;
});
