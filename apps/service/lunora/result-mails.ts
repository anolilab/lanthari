/**
 * The mail after a scheduled check on a plan without alerts (`lib/result-mail.ts`): it tells the owners and admins what the check found,
 * because nothing else would bring them back to the report. On for every site until someone switches it off (`sites.resultMail`), in the
 * site's settings or with the signed link in the mail. A plan with alerts gets those instead (`lunora/alerts.ts`), never both.
 *
 * `runs.finish` and `runs.fail` put a message on `alertQueue`; the consumer calls `deliver` on the site's shard. The claim is the one of
 * the alerts (`runs.alertedAt`), as a run gets one or the other.
 */
import { LunoraError } from "@lunora/errors";

import { internal } from "#lunora/_generated/internal.js";
import type { Doc } from "#lunora/_generated/server.js";
import { internalAction, internalMutation, v } from "#lunora/_generated/server.js";

import { ignoredAnchors } from "./findings.js";
import { appBaseUrl, readEnv } from "./lib/env.js";
import { failureLoggerOf } from "./lib/failure.js";
import { ownersAndAdmins } from "./lib/org-emails.js";
import { orgPlan } from "./lib/org-plan.js";
import type { CheckResult } from "./lib/result-mail.js";
import { resultFailedMail, resultMail } from "./lib/result-mail.js";
import type { ListMail } from "./lib/send-once.js";
import { sendOnce } from "./lib/send-once.js";
import { RESULT_PURPOSE, unsubscribeUrl } from "./lib/unsubscribe.js";
import type { PlanLimits } from "./plans.js";
import { rlsInternalMutation, rlsInternalQuery } from "./policies/index.js";
import { recordActivity } from "./saas/index.js";

/** Whether a scheduled run of this site is followed by the mail. A "check now" is not: the person who starts one is looking at the app. */
export const wantsResultMail = (run: Pick<Doc<"runs">, "trigger">, site: Pick<Doc<"sites">, "resultMail">, limits: Pick<PlanLimits, "alerts">): boolean =>
    run.trigger === "schedule" && !limits.alerts && site.resultMail !== false;

interface ResultData {
    /** What the check found; `null` for a check that failed. */
    result: CheckResult | null;
    locale: "de" | "en";
    name: string;
}

/** What the mail of one run says, or `null` when none goes out any more: switched off, or a plan with alerts since. */
export const data = rlsInternalQuery.input({ organizationId: v.string(), runId: v.id("runs") }).query(async ({ args: { organizationId, runId }, ctx }): Promise<ResultData | null> => {
    const run = await ctx.db.get("runs", runId);

    if (!run || run.organizationId !== organizationId) {
        return null;
    }

    const [site, { plan }] = await Promise.all([ctx.db.get("sites", run.siteId), orgPlan(ctx, organizationId)]);

    if (!site || !wantsResultMail(run, site, plan.limits)) {
        return null;
    }

    const about = { locale: site.language, name: site.name };

    if (run.counts === undefined || run.diff === undefined) {
        return { ...about, result: null };
    }

    const { counts, diff } = run;

    if (diff.rulesChanged === true) {
        return { ...about, result: { change: "rules", counts } };
    }

    // What the customer marked ignored or a false positive is no news when it comes back.
    const ignored = diff.new.length === 0 ? new Set<string>() : await ignoredAnchors(ctx, organizationId, run.siteId);
    const fresh = diff.new.filter((key) => !ignored.has(key));
    const firstRead = new Set(diff.firstRead);

    return { ...about, result: { change: { fixed: diff.fixed.length, fresh: fresh.length, freshOnFirstRead: fresh.filter((key) => firstRead.has(key)).length }, counts } };
});

export const deliver = internalAction.input({ organizationId: v.string(), runId: v.id("runs"), siteId: v.string() }).action(async ({ args: { organizationId, runId, siteId }, ctx }): Promise<{ sent: number }> => {
    if (ctx.shardKey !== organizationId) {
        throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
    }

    const about = await ctx.runQuery(internal.result_mails.data, { organizationId, runId });

    if (about === null) {
        return { sent: 0 };
    }

    const secret = (await readEnv(ctx, "BETTER_AUTH_SECRET")) ?? "";
    const appUrl = await appBaseUrl(ctx);
    const { sent } = await sendOnce(
        {
            claim: async () => ctx.runMutation(internal.alerts.claim, { organizationId, runId }),
            log: failureLoggerOf(ctx.log),
            release: async () => {
                await ctx.runMutation(internal.alerts.release, { organizationId, runId });
            },
            send: async ({ headers, html, subject, text, to }: ListMail & { to: string }) => {
                await ctx.runAction(internal.mail.sendEmail, { headers, ...(html === undefined ? {} : { html }), subject, text, to });
            },
        },
        String(runId),
        async () => ownersAndAdmins(organizationId),
        async ({ locales }, to) => {
            const locale = locales[to] ?? about.locale;
            const link = await unsubscribeUrl(secret, appUrl, RESULT_PURPOSE, { e: to, l: locale, o: organizationId, s: siteId });
            const input = { locale, siteName: about.name, unsubscribeUrl: link };
            const mail =
                about.result === null
                    ? resultFailedMail({ ...input, reportUrl: `${appUrl}/sites/${siteId}` })
                    : resultMail({ ...input, ...about.result, reportUrl: `${appUrl}/sites/${siteId}/runs/${String(runId)}` });

            return { ...mail, headers: { "List-Unsubscribe": `<${link}>` } };
        },
    );

    if (sent > 0) {
        await ctx.runMutation(internal.activity.recordSystem, { action: "alert.sent", kind: "result", organizationId, recipients: sent, runId: String(runId), siteId });
    }

    return { sent };
});

/** Switches the mail off for a site. Called from `switchOffFor`, which has checked who asks. */
export const switchOff = rlsInternalMutation.input({ organizationId: v.string(), siteId: v.id("sites") }).mutation(async ({ args, ctx }): Promise<boolean> => {
    if (ctx.shardKey !== args.organizationId) {
        throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
    }

    const site = await ctx.db.get("sites", args.siteId);

    if (!site || site.organizationId !== args.organizationId || site.resultMail === false) {
        return false;
    }

    await ctx.db.patch("sites", args.siteId, { resultMail: false });
    await recordActivity(ctx, { action: "alerts.unsubscribed", actorId: "recipient", organizationId: args.organizationId, subjectId: String(args.siteId), subjectType: "site" });

    return true;
});

/**
 * What the signed link asks for: the mail off for the site, for everyone who gets it. The link does not expire, so it counts only while the
 * person it was sent to is still an owner or admin; someone who left must not change a setting of the organisation.
 */
export const switchOffFor = internalAction.input({ email: v.string(), organizationId: v.string(), siteId: v.string() }).action(async ({ args: { email, organizationId, siteId }, ctx }): Promise<boolean> => {
    if (ctx.shardKey !== organizationId) {
        throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
    }

    const { emails } = await ownersAndAdmins(organizationId);

    return emails.includes(email) && (await ctx.runMutation(internal.result_mails.switchOff, { organizationId, siteId: siteId as never }));
});

/** The unsubscribe link's way onto a shard, as in `alerts.requestUnsubscribe`. */
export const requestSwitchOff = internalMutation.input({ email: v.string(), organizationId: v.string(), siteId: v.string() }).mutation(async ({ args, ctx }): Promise<null> => {
    await ctx.scheduler.runAfter(0, internal.result_mails.switchOffFor, args, { shardKey: args.organizationId });

    return null;
});
