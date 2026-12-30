/**
 * Test stand-in for `lunora/_generated/internal.ts`. In production `internal.sites.x` is a generated
 * reference the runtime resolves; the in-memory harness wants the registered function itself. This maps
 * `internal.<module>.<fn>` to `<module>.<fn>` for the modules the tests load.
 */
import * as abuse from "../../lunora/abuse";
import * as activity from "../../lunora/activity";
import * as alert_channels from "../../lunora/alert-channels";
import * as alerts from "../../lunora/alerts";
import * as changes from "../../lunora/changes";
import * as check_header from "../../lunora/check-header";
import * as clients from "../../lunora/clients";
import * as contact_caps from "../../lunora/contact-caps";
import * as data_export from "../../lunora/data-export";
import * as findings from "../../lunora/findings";
import * as inventory from "../../lunora/inventory";
import * as monthly_report from "../../lunora/monthly-report";
import * as ops from "../../lunora/ops";
import * as result_mails from "../../lunora/result-mails";
import * as manual_checks from "../../lunora/manual-checks";
import * as metrics from "../../lunora/metrics";
import * as privacy from "../../lunora/privacy";
import * as shots from "../../lunora/shots";
import * as site_logins from "../../lunora/site-logins";
import * as sites from "../../lunora/sites";
import { action, internalAction, internalMutation, v } from "#lunora/_generated/server.js";
import * as runs from "../../lunora/runs";
import * as public_checks from "../../lunora/public-checks";
import * as ratelimit from "../../lunora/ratelimit";
import * as referrals from "../../lunora/referrals";
import * as retention from "../../lunora/retention";
import * as session_cleanup from "../../lunora/session-cleanup";
import * as trials from "../../lunora/trials";
import * as verification from "../../lunora/verification";

/** Mail that `internal.mail.sendEmail` would have sent; the real one needs the Workers runtime. */
export const sentMail: { headers?: Record<string, string>; subject: string; text?: string; to: string }[] = [];

/** How many of the next sends throw, and from which send on every one does (`failAfter`: the number that go out first); a test sets them to see what the caller does when the mail service fails. */
export const mailControl: { failAfter: number | undefined; failNext: number } = { failAfter: undefined, failNext: 0 };

const mail = {
    sendEmail: internalAction
        .input({ headers: v.optional(v.record(v.string(), v.string())), subject: v.string(), text: v.optional(v.string()), to: v.string() })
        .action(async ({ args }): Promise<{ id: string }> => {
            if (mailControl.failAfter !== undefined && sentMail.length >= mailControl.failAfter) {
                throw new Error("the mail service is down");
            }

            if (mailControl.failNext > 0) {
                mailControl.failNext -= 1;

                throw new Error("the mail service is down");
            }

            sentMail.push(args);

            return { id: `m${sentMail.length}` };
        }),
};

/** The reminders the scheduler handed to `internal.payment.remindTrial`; the real one needs the Workers runtime to find the owners. */
export const trialReminders: { endsAt: number; kind: string; organizationId: string }[] = [];

const payment = {
    remindTrial: internalAction
        .input({ endsAt: v.number(), kind: v.union(v.literal("day11"), v.literal("last-day")), organizationId: v.string() })
        .action(async ({ args }): Promise<{ sent: number }> => {
            trialReminders.push(args);

            return { sent: 0 };
        }),
};

/** The notices the scheduler handed to `internal.downgrade_notice.notify`; the real one needs the Workers runtime to find the owners. */
export const downgradeNotices: { changedAt: number; from: string; loginsErased: number; organizationId: string; paused: number; to: string }[] = [];

const downgrade_notice = {
    notify: internalAction
        .input({ changedAt: v.number(), from: v.string(), loginsErased: v.number(), organizationId: v.string(), paused: v.number(), to: v.string() })
        .action(async ({ args }): Promise<{ sent: number }> => {
            downgradeNotices.push(args);

            return { sent: 0 };
        }),
};

const modules: Record<string, unknown> = {
    abuse,
    activity,
    alert_channels,
    alerts,
    changes,
    check_header,
    clients,
    contact_caps,
    data_export,
    downgrade_notice,
    findings,
    inventory,
    mail,
    manual_checks,
    metrics,
    monthly_report,
    ops,
    payment,
    privacy,
    public_checks,
    ratelimit,
    referrals,
    result_mails,
    retention,
    runs,
    session_cleanup,
    shots,
    site_logins,
    sites,
    trials,
    verification,
};

/** Each function also carries the `ns:fn` path the scheduler dispatches by (production's generated refs do the same). */
const refs = new Map<string, unknown>();

const moduleRefs = (namespace: string): unknown =>
    new Proxy(
        {},
        {
            get: (_target, name: string) => {
                const path = `${namespace}:${name}`;
                const registered = (modules[namespace] as Record<string, object>)[name];

                if (!refs.has(path)) {
                    refs.set(path, Object.assign(Object.create(registered), { __lunoraRef: path }));
                }

                return refs.get(path);
            },
        },
    );

export const internal = new Proxy({}, { get: (_target, name: string) => (name in modules ? moduleRefs(name) : undefined) });

/** What `metrics.increment` was asked to count. The real one runs on the root shard and is refused on an organisation's, which is the only shard these harnesses run. */
export const counted: { at: number; metric: string }[] = [];

/** Stand-in for the job a count queues on the root shard (`lib/count-event.ts`): it records what it was asked, so a test sees what was counted. */
export const countStub = internalMutation.input({ at: v.number(), metric: v.string() }).mutation(async ({ args }): Promise<null> => {
    counted.push(args);

    return null;
});

/** A public door onto `alerts.deliver`, because the harness only enters internal functions through another function. */
export const callDeliver = action
    .input({ kind: v.union(v.literal("failed"), v.literal("findings")), organizationId: v.string(), runId: v.id("runs"), siteId: v.string() })
    .action(async ({ args, ctx }): Promise<{ sent: number }> => ctx.runAction(alerts.deliver, args));

/** A public door onto `result_mails.deliver`, for the same reason. */
export const callResultDeliver = action
    .input({ organizationId: v.string(), runId: v.id("runs"), siteId: v.string() })
    .action(async ({ args, ctx }): Promise<{ sent: number }> => ctx.runAction(result_mails.deliver, args));

/** A public door onto `result_mails.switchOffFor`, for the same reason. */
export const callSwitchOffFor = action
    .input({ email: v.string(), organizationId: v.string(), siteId: v.string() })
    .action(async ({ args, ctx }): Promise<boolean> => ctx.runAction(result_mails.switchOffFor, args));

/** The job a verified site schedules on the root shard. These harnesses run one organisation's shard only, where it would be refused. */
export const noteHostStub = internalMutation.input({ host: v.string(), organizationId: v.string() }).mutation(async (): Promise<null> => null);

/** A public door onto `monthly_report.deliver`, for the same reason. */
export const callMonthlyDeliver = action
    .input({ month: v.string(), organizationId: v.string(), siteId: v.id("sites") })
    .action(async ({ args, ctx }): Promise<{ sent: number }> => ctx.runAction(monthly_report.deliver, args));

/** A public door onto `shots.erase`, for the same reason. */
export const callShotsErase = action
    .input({ organizationId: v.string(), prefixes: v.array(v.string()) })
    .action(async ({ args, ctx }): Promise<{ deleted: number; retrying: boolean }> => ctx.runAction(shots.erase, args));
