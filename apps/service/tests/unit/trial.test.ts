import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as activity from "../../lunora/activity";
import { effectivePlanId, TRIAL_MS, TRIAL_RETENTION_DAYS } from "../../lunora/lib/trial";
import { notifyTrial, trialMail } from "../../lunora/lib/trial-notice";
import schema from "../../lunora/schema";
import * as runs from "../../lunora/runs";
import * as sites from "../../lunora/sites";
import * as trials from "../../lunora/trials";
import * as verification from "../../lunora/verification";
import { noteHostStub } from "../support/internal-shim";

/** The 14-day Pro trial: recording it, the plan it grants, its end (also when the job never runs), and its abuse paths. */

const ORG = "org_1";
const ROOT = "__root__";
const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2026, 11, 1);
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const admin = { appRole: "admin", userId: "admin_1" };

const root = () => lunoraTest(schema, { shardKey: ROOT });

const tokens = new Map<string, string>();

const network = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    const token = tokens.get(url.hostname);

    if (url.hostname === "cloudflare-dns.com") {
        return Response.json({ Status: 0 });
    }

    return url.pathname === "/" && token
        ? new Response(`<html><head><meta name="lanthari-verify" content="${token}"></head></html>`, { headers: { "content-type": "text/html" }, status: 200 })
        : new Response("nope", { status: 404 });
}) as unknown as typeof fetch;

const shard = () =>
    lunoraTest(schema, {
        fetch: network,
        functions: {
            "sites:recordVerification": sites.recordVerification,
            "sites:reserveCheck": sites.reserveCheck,
            "sites:verificationTarget": sites.verificationTarget,
            "trials:noteHost": noteHostStub,
            "verification:recheck": verification.recheck,
        },
        shardKey: ORG,
    }).withIdentity(owner);

type Root = ReturnType<typeof root>;
type Shard = ReturnType<typeof shard>;

let opened: { close: () => void }[] = [];

const open = <T extends { close: () => void }>(harness: T): T => {
    opened.push(harness);

    return harness;
};

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(START);
    tokens.clear();
});

afterEach(() => {
    for (const harness of opened) {
        harness.close();
    }

    opened = [];
    vi.useRealTimers();
});

const start = (t: Root, organizationId = ORG, userId = "u1", locale: "de" | "en" = "de") =>
    t.run((ctx) => ctx.runMutation(trials.start, { locale, organizationId, userId }));
const trialRow = (t: Root, organizationId = ORG) =>
    t.run((ctx) =>
        ctx.db
            .query("trials")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .first(),
    );
const jobs = (t: Root | Shard) => t.scheduler.list().map((job) => job.functionPath);

describe("the plan an organisation is held to", () => {
    const end = START + TRIAL_MS;

    it("is Pro while the trial runs and nothing is paid, Free after", () => {
        expect(effectivePlanId("free", end, START)).toBe("pro");
        expect(effectivePlanId(undefined, end, START)).toBe("pro");
        expect(effectivePlanId("free", end, end - 1)).toBe("pro");
        expect(effectivePlanId("free", end, end)).toBe("free");
        expect(effectivePlanId("free", end, end + DAY)).toBe("free");
        expect(effectivePlanId("free", undefined, START)).toBe("free");
        expect(effectivePlanId("free", null, START)).toBe("free");
    });

    it("lets a paid plan win, whatever the trial says", () => {
        expect(effectivePlanId("agency", end, START)).toBe("agency");
        expect(effectivePlanId("pro", end, START)).toBe("pro");
        expect(effectivePlanId("agency", end, end + DAY)).toBe("agency");
    });
});

describe("starting a trial", () => {
    it("records 14 days, schedules the end and both reminders, and tells the shard", async () => {
        const t = open(root());

        expect(await start(t)).toEqual({ started: true });
        expect(await trialRow(t)).toMatchObject({ endsAt: START + 14 * DAY, locale: "de", organizationId: ORG, startsAt: START, userId: "u1" });
        // The count of the trial that began is queued with it, and nothing else about the trial is in it (`tests/unit/metrics.test.ts`).
        expect(jobs(t).sort()).toEqual(["metrics:increment", "payment:remindTrial", "payment:remindTrial", "sites:applyTrial", "trials:end"]);

        const reminders = t.scheduler.list().filter((job) => job.functionPath === "payment:remindTrial");

        expect(reminders.map((job) => (job.args as { kind: string }).kind).sort()).toEqual(["day11", "last-day"]);
        expect(reminders.map((job) => job.scheduledFor).sort()).toEqual([START + 11 * DAY, START + 13 * DAY]);
    });

    it("gives one trial per organisation", async () => {
        const t = open(root());

        expect(await start(t)).toEqual({ started: true });
        expect(await start(t)).toEqual({ started: false });
    });

    it("gives none to an owner who already had one for another organisation, even after that one was deleted", async () => {
        const t = open(root());

        await start(t, "org_a", "u1");

        expect(await start(t, "org_b", "u1")).toEqual({ started: false });
        expect(await trialRow(t, "org_b")).toBeNull();
        expect(await start(t, "org_c", "u2")).toEqual({ started: true });
    });

    it("a deleted account's id leaves its trial rows, and a new account gets its own trial", async () => {
        const t = open(root());

        await start(t, "org_a", "u1");

        expect(await t.run((ctx) => ctx.runMutation(trials.forgetUser, { userId: "u1" }))).toEqual({ cleared: 1 });
        expect(await trialRow(t, "org_a")).toMatchObject({ userId: "deleted-account" });
        expect(await start(t, "org_b", "u3")).toEqual({ started: true });
    });

    it("runs on the root shard only", async () => {
        const t = open(lunoraTest(schema, { shardKey: ORG }));

        await expect(t.run((ctx) => ctx.runMutation(trials.start, { locale: "de", organizationId: ORG, userId: "u1" }))).rejects.toMatchObject({
            code: "FORBIDDEN",
        });
    });
});

describe("ending a trial", () => {
    it("the end job ends it once and pushes it to the shard", async () => {
        const t = open(root());

        await start(t);
        await t.scheduler.advance(1000);
        vi.setSystemTime(START + 14 * DAY);
        await t.run((ctx) => ctx.runMutation(trials.end, { endsAt: START + 14 * DAY, organizationId: ORG }));

        expect(await trialRow(t)).toMatchObject({ endedReason: "expired" });

        const pushes = t.scheduler.list().filter((job) => job.functionPath === "sites:applyTrial");

        expect(pushes.map((job) => (job.args as { event?: string }).event)).toContain("ended");

        const count = pushes.length;

        await t.run((ctx) => ctx.runMutation(trials.end, { endsAt: START + 14 * DAY, organizationId: ORG }));

        expect(t.scheduler.list().filter((job) => job.functionPath === "sites:applyTrial")).toHaveLength(count);
    });

    it("an end job made for an end that moved does nothing", async () => {
        const t = open(root().withIdentity(admin));

        await start(t);
        await t.mutation(trials.adminExtend, { days: 7, organizationId: ORG });
        vi.setSystemTime(START + 14 * DAY);
        await t.run((ctx) => ctx.runMutation(trials.end, { endsAt: START + 14 * DAY, organizationId: ORG }));

        expect(await trialRow(t)).toMatchObject({ endsAt: START + 21 * DAY });
        expect((await trialRow(t))?.endedAt ?? null).toBeNull();
    });

    it("a second organisation with a trial that verifies a host the first one verified loses its trial at once", async () => {
        const t = open(root());

        await start(t, "org_a", "u1");
        await start(t, "org_b", "u2");
        vi.setSystemTime(START + DAY);
        await t.run((ctx) => ctx.runMutation(trials.noteHost, { host: "kunde.example.de", organizationId: "org_a" }));

        expect((await trialRow(t, "org_a"))?.endedAt ?? null).toBeNull();

        await t.run((ctx) => ctx.runMutation(trials.noteHost, { host: "kunde.example.de", organizationId: "org_b" }));

        expect(await trialRow(t, "org_b")).toMatchObject({ endedReason: "host", endsAt: START + DAY });
        expect((await trialRow(t, "org_a"))?.endedAt ?? null).toBeNull();
    });

    it("a www. prefix is the same host, in either order, but another subdomain is not", async () => {
        const t = open(root());

        await start(t, "org_a", "u1");
        await start(t, "org_b", "u2");
        await start(t, "org_c", "u3");
        await t.run((ctx) => ctx.runMutation(trials.noteHost, { host: "www.kunde.example.de", organizationId: "org_a" }));
        await t.run((ctx) => ctx.runMutation(trials.noteHost, { host: "shop.kunde.example.de", organizationId: "org_c" }));

        expect((await trialRow(t, "org_c"))?.endedAt ?? null).toBeNull();

        await t.run((ctx) => ctx.runMutation(trials.noteHost, { host: "kunde.example.de", organizationId: "org_b" }));

        expect(await trialRow(t, "org_b")).toMatchObject({ endedReason: "host" });
        expect((await trialRow(t, "org_a"))?.endedAt ?? null).toBeNull();
    });

    it("the same organisation verifying a host again, or one without a trial, changes nothing", async () => {
        const t = open(root());

        await start(t, "org_a", "u1");
        await t.run((ctx) => ctx.runMutation(trials.noteHost, { host: "kunde.example.de", organizationId: "org_a" }));
        await t.run((ctx) => ctx.runMutation(trials.noteHost, { host: "kunde.example.de", organizationId: "org_a" }));
        await t.run((ctx) => ctx.runMutation(trials.noteHost, { host: "kunde.example.de", organizationId: "org_x" }));

        expect((await trialRow(t, "org_a"))?.endedAt ?? null).toBeNull();
        expect(await t.run((ctx) => ctx.db.query("trial_hosts").collect())).toHaveLength(1);
    });
});

describe("deleting the trials that ended long ago", () => {
    const WINDOW = TRIAL_RETENTION_DAYS * DAY;
    const prune = (t: Root) => t.run((ctx) => ctx.runMutation(trials.prune, {}));
    const pruneJobs = (t: Root) => t.scheduler.list().filter((job) => job.functionPath === "trials:prune");
    const insertTrial = (t: Root, organizationId: string, endsAt: number, userId = organizationId) =>
        t.run((ctx) => ctx.db.insert("trials", { endsAt, locale: "de", organizationId, startsAt: endsAt - 14 * DAY, updatedAt: endsAt, userId }));
    const insertHost = (t: Root, organizationId: string, host: string) => t.run((ctx) => ctx.db.insert("trial_hosts", { createdAt: START, host, organizationId }));
    const hostRows = (t: Root) => t.run((ctx) => ctx.db.query("trial_hosts").collect());

    it("deletes a trial that ended more than 24 months ago, with the hosts it confirmed", async () => {
        const t = open(root());

        await insertTrial(t, "org_old", START - WINDOW - DAY);
        await insertHost(t, "org_old", "alt.example.de");
        await insertHost(t, "org_old", "alt-shop.example.de");
        await insertHost(t, "org_new", "neu.example.de");

        expect(await prune(t)).toEqual({ deleted: 1 });
        expect(await trialRow(t, "org_old")).toBeNull();
        expect((await hostRows(t)).map((row) => row.host)).toEqual(["neu.example.de"]);
        expect(pruneJobs(t)).toHaveLength(0);
    });

    it("keeps a trial inside the window, and it still gives one trial per person and per host", async () => {
        const t = open(root());

        await insertTrial(t, "org_a", START - WINDOW + DAY, "u1");
        await insertHost(t, "org_a", "kunde.example.de");

        expect(await prune(t)).toEqual({ deleted: 0 });
        expect(await trialRow(t, "org_a")).not.toBeNull();
        expect(await hostRows(t)).toHaveLength(1);
        expect(await start(t, "org_b", "u1")).toEqual({ started: false });

        await start(t, "org_c", "u2");
        await t.run((ctx) => ctx.runMutation(trials.noteHost, { host: "kunde.example.de", organizationId: "org_c" }));

        expect(await trialRow(t, "org_c")).toMatchObject({ endedReason: "host" });
    });

    it("judges a trial by its end, whether or not the end job ever ran, and lets the person and the host have a trial again", async () => {
        const t = open(root());

        await insertTrial(t, "org_a", START - WINDOW - 1, "u1");
        await insertHost(t, "org_a", "kunde.example.de");

        expect(await start(t, "org_b", "u1")).toEqual({ started: false });
        expect(await prune(t)).toEqual({ deleted: 1 });
        expect(await start(t, "org_b", "u1")).toEqual({ started: true });
        await t.run((ctx) => ctx.runMutation(trials.noteHost, { host: "kunde.example.de", organizationId: "org_b" }));

        expect((await trialRow(t, "org_b"))?.endedAt ?? null).toBeNull();
    });

    it("deletes a bounded batch and schedules the next run when more are left", async () => {
        const t = open(root());

        for (let index = 0; index <= 50; index += 1) {
            await insertTrial(t, `org_${String(index)}`, START - WINDOW - DAY);
        }

        expect(await prune(t)).toEqual({ deleted: 50 });
        expect(await t.run((ctx) => ctx.db.query("trials").collect())).toHaveLength(1);
        expect(pruneJobs(t)).toHaveLength(1);

        expect(await prune(t)).toEqual({ deleted: 1 });
        expect(await t.run((ctx) => ctx.db.query("trials").collect())).toHaveLength(0);
        expect(pruneJobs(t)).toHaveLength(1);
    });

    it("keeps the trial until its last host is gone when it has more hosts than one batch", async () => {
        const t = open(root());

        await insertTrial(t, "org_old", START - WINDOW - DAY);

        for (let index = 0; index < 101; index += 1) {
            await insertHost(t, "org_old", `h${String(index)}.example.de`);
        }

        expect(await prune(t)).toEqual({ deleted: 0 });
        expect(await trialRow(t, "org_old")).not.toBeNull();
        expect(await hostRows(t)).toHaveLength(1);
        expect(pruneJobs(t)).toHaveLength(1);
        expect(await prune(t)).toEqual({ deleted: 1 });
        expect(await hostRows(t)).toHaveLength(0);
    });

    it("is run every night by a cron", async () => {
        const { default: crons } = await import("../../lunora/crons");

        expect(crons.jobs().filter((job) => job.functionPath === "trials:prune")).toHaveLength(1);
    });

    it("runs on the root shard only", async () => {
        await expect(open(lunoraTest(schema, { shardKey: ORG })).run((ctx) => ctx.runMutation(trials.prune, {}))).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
});

describe("the reminder target", () => {
    const target = (t: Root, endsAt: number) => t.run((ctx) => ctx.runQuery(trials.reminderTarget, { endsAt, organizationId: ORG }));

    it("answers the trial's language while the end it was made for stands", async () => {
        const t = open(root());

        await start(t, ORG, "u1", "en");

        expect(await target(t, START + 14 * DAY)).toEqual({ locale: "en" });
    });

    it("answers nothing when the end moved, the trial is over, or it is gone", async () => {
        const t = open(root().withIdentity(admin));

        expect(await target(t, START + 14 * DAY)).toBeNull();

        await start(t);
        await t.mutation(trials.adminExtend, { days: 7, organizationId: ORG });

        expect(await target(t, START + 14 * DAY)).toBeNull();
        expect(await target(t, START + 21 * DAY)).toEqual({ locale: "de" });

        vi.setSystemTime(START + 21 * DAY);

        expect(await target(t, START + 21 * DAY)).toBeNull();
    });

    it("answers nothing for an ended trial, or one the organisation pays for", async () => {
        const t = open(root().withIdentity(admin));

        await start(t);
        await t.run((ctx) =>
            ctx.db.insert("payment_subscriptions", {
                cancelAtPeriodEnd: false,
                createdAt: START,
                priceId: "prod_pro",
                priceIds: ["prod_pro"],
                provider: "dev",
                providerSubscriptionId: "sub_1",
                quantity: 1,
                referenceId: ORG,
                state: "active",
                updatedAt: START,
            } as never),
        );

        expect(await target(t, START + 14 * DAY)).toBeNull();

        await t.run(async (ctx) => {
            const row = await ctx.db.query("payment_subscriptions").first();

            await ctx.db.patch("payment_subscriptions", (row as { _id: never })._id, { state: "canceled" } as never);
        });

        expect(await target(t, START + 14 * DAY)).toEqual({ locale: "de" });

        await t.mutation(trials.adminEnd, { organizationId: ORG });

        expect(await target(t, START + 14 * DAY)).toBeNull();
    });
});

describe("the platform admin", () => {
    it("ends and extends a trial, and no one else may", async () => {
        const t = open(root().withIdentity(admin));

        await start(t);

        expect(await t.query(trials.adminTrials, { organizationIds: [ORG, "other"] })).toEqual([
            { endsAt: START + 14 * DAY, organizationId: ORG, startsAt: START },
        ]);
        expect(await t.mutation(trials.adminExtend, { days: 7, organizationId: ORG })).toEqual({ endsAt: START + 21 * DAY });
        expect(await t.mutation(trials.adminEnd, { organizationId: ORG })).toEqual({ ended: true });
        expect(await trialRow(t)).toMatchObject({ endedReason: "admin" });
        expect(await t.mutation(trials.adminEnd, { organizationId: ORG })).toEqual({ ended: false });

        // extending an ended trial starts it again from now
        expect(await t.mutation(trials.adminExtend, { days: 3, organizationId: ORG })).toEqual({ endsAt: START + 3 * DAY });
        expect((await trialRow(t))?.endedAt ?? null).toBeNull();

        await expect(t.withIdentity(owner).mutation(trials.adminEnd, { organizationId: ORG })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.withIdentity(owner).query(trials.adminTrials, { organizationIds: [ORG] })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.mutation(trials.adminExtend, { days: 0, organizationId: ORG })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        await expect(t.mutation(trials.adminEnd, { organizationId: "none" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
});

/** A shard with `count` verified, active sites on the Pro plan the trial grants. */
const withSites = async (t: Shard, count: number): Promise<string[]> => {
    const ids: string[] = [];

    for (const host of ["a.example.de", "b.example.de", "c.example.de"].slice(0, count)) {
        const siteId = await t.mutation(sites.create, { address: host, cadence: "monthly", language: "de" });

        tokens.set(host, (await t.query(sites.get, { siteId })).site.verification.token);
        await t.action(verification.check, { siteId });
        ids.push(String(siteId));
    }

    return ids;
};

const push = (t: Shard, trialEndsAt: number | null, version = 1, event?: "ended" | "extended" | "started", reason?: "admin" | "expired" | "host") =>
    t.run((ctx) => ctx.runMutation(sites.applyTrial, { event, organizationId: ORG, reason, trialEndsAt, version }));

const activeCount = async (t: Shard): Promise<number> => (await t.query(sites.list, {})).sites.filter((entry) => !entry.site.paused).length;

describe("on the organisation's shard", () => {
    it("a trial makes the organisation Pro, with the end for the banner", async () => {
        const t = open(shard());

        expect(await t.query(sites.list, {})).toMatchObject({ plan: "free" });

        await push(t, START + 14 * DAY, 1, "started");

        const listed = await t.query(sites.list, {});

        expect(listed).toMatchObject({ plan: "pro", trialEndsAt: START + 14 * DAY });
        expect(listed.planLimits.sites).toBe(3);
    });

    it("is Free after day 14 even when the end job never ran, and the sites over the limit are paused at the next write", async () => {
        const t = open(shard());

        await push(t, START + 14 * DAY, 1, "started");
        const ids = await withSites(t, 3);

        expect(await activeCount(t)).toBe(3);

        // no job runs: the clock only moves
        vi.setSystemTime(START + 14 * DAY + 1);

        const listed = await t.query(sites.list, {});

        expect(listed.plan).toBe("free");
        expect(listed.trialEndsAt).toBeUndefined();
        expect(listed.planLimits.sites).toBe(1);

        // the next run of a site holds the sites to the plan: the newest are paused, nothing is deleted
        const [first, , last] = ids;

        await t.run((ctx) => ctx.runMutation(runs.scheduled, { organizationId: ORG, siteId: last as never }));

        const after = (await t.query(sites.list, {})).sites;

        expect(first).toBeDefined();
        expect(after).toHaveLength(3);
        expect(after.filter((entry) => !entry.site.paused).map((entry) => entry.site.host)).toEqual(["a.example.de"]);
        expect(after.filter((entry) => entry.site.paused).every((entry) => entry.site.pauseReason === "plan")).toBe(true);
    });

    it("the end push pauses the sites over the Free limit and writes the feed entries", async () => {
        const t = open(shard());

        await push(t, START + 14 * DAY, 1, "started");
        await withSites(t, 3);
        vi.setSystemTime(START + 14 * DAY);

        expect(await push(t, START + 14 * DAY, 2, "ended", "expired")).toEqual({ paused: 2 });
        expect(await activeCount(t)).toBe(1);

        const entries = (await t.query(activity.forOrganization, {})).entries;

        expect(entries.map((entry) => entry.action)).toEqual(expect.arrayContaining(["plan.trial_started", "plan.trial_ended", "plan.changed"]));
        expect(entries.find((entry) => entry.action === "plan.trial_ended")?.meta).toEqual({ reason: "expired" });
        expect(entries.find((entry) => entry.action === "plan.changed")?.meta).toEqual({ from: "pro", to: "free" });
    });

    it("a paid plan during the trial wins, and keeps its sites when the trial ends", async () => {
        const t = open(shard());

        await push(t, START + 14 * DAY, 1, "started");
        await withSites(t, 3);
        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 5, organizationId: ORG, plan: "agency" }));

        expect((await t.query(sites.list, {})).plan).toBe("agency");

        vi.setSystemTime(START + 15 * DAY);
        await push(t, START + 14 * DAY, 2, "ended", "expired");

        expect((await t.query(sites.list, {})).plan).toBe("agency");
        expect(await activeCount(t)).toBe(3);
    });

    it("a subscription that ends during the trial changes nothing until the trial ends", async () => {
        const t = open(shard());

        await push(t, START + 14 * DAY, 1, "started");
        await withSites(t, 3);
        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 5, organizationId: ORG, plan: "pro" }));
        vi.setSystemTime(START + 5 * DAY);

        expect(await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 6, organizationId: ORG, plan: "free" }))).toEqual({ paused: 0 });
        expect((await t.query(sites.list, {})).plan).toBe("pro");
        expect(await activeCount(t)).toBe(3);

        vi.setSystemTime(START + 14 * DAY);
        await push(t, START + 14 * DAY, 2, "ended", "expired");

        expect(await activeCount(t)).toBe(1);
    });

    it("an older push landing late does not undo a newer one", async () => {
        const t = open(shard());

        await push(t, START + 14 * DAY, 2, "started");
        await push(t, START + 30 * DAY, 1, "extended");

        expect((await t.query(sites.list, {})).trialEndsAt).toBe(START + 14 * DAY);
    });

    it("an admin extension keeps the sites running and is in the feed", async () => {
        const t = open(shard());

        await push(t, START + 14 * DAY, 1, "started");
        await withSites(t, 2);
        vi.setSystemTime(START + 13 * DAY);
        await push(t, START + 21 * DAY, 2, "extended");
        vi.setSystemTime(START + 15 * DAY);

        expect((await t.query(sites.list, {})).plan).toBe("pro");
        expect(await activeCount(t)).toBe(2);
        expect((await t.query(activity.forOrganization, {})).entries.map((entry) => entry.action)).toContain("plan.trial_extended");
    });
});

describe("the reminders", () => {
    const deps = (overrides: Partial<Parameters<typeof notifyTrial>[0]> = {}) => {
        const claimed = new Set<string>();
        const sent: { subject: string; text: string; to: string }[] = [];

        return {
            claimed,
            deps: {
                appUrl: "https://app.example",
                claim: async (key: string) => (claimed.has(key) ? false : (claimed.add(key), true)),
                recipients: async () => ({ emails: ["a@example.de", "b@example.de"], name: "Kunde GmbH" }),
                release: async (key: string) => {
                    claimed.delete(key);
                },
                send: async (mail: { subject: string; text: string; to: string }) => {
                    sent.push(mail);
                },
                ...overrides,
            },
            sent,
        };
    };
    const input = { endsAt: START + 14 * DAY, kind: "day11" as const, locale: "de" as const, organizationId: ORG, paidPlansOnSale: true };

    it("mails the owners and admins once per reminder, and again for none of the redeliveries", async () => {
        const { deps: d, sent } = deps();

        expect(await notifyTrial(d, input)).toEqual({ sent: 2 });
        expect(await notifyTrial(d, input)).toEqual({ sent: 0 });
        expect(await notifyTrial(d, { ...input, kind: "last-day" })).toEqual({ sent: 2 });
        expect(sent).toHaveLength(4);
    });

    it("gives the claim back when nothing went out, so the retry sends it", async () => {
        let fail = true;
        const { deps: d, sent } = deps({
            send: async (mail) => {
                if (fail) {
                    throw new Error("down");
                }

                sent.push(mail);
            },
        });

        await expect(notifyTrial(d, input)).rejects.toThrow("down");

        fail = false;

        expect(await notifyTrial(d, input)).toEqual({ sent: 2 });
    });

    it("words each mail in the organisation's language, with the end date and the billing link", () => {
        const de = trialMail("de", "day11", { billingUrl: "https://app.example/settings/billing", endsAt: START + 14 * DAY, organizationName: "Kunde GmbH", paidPlansOnSale: true });
        const en = trialMail("en", "last-day", {
            billingUrl: "https://app.example/settings/billing",
            endsAt: START + 14 * DAY,
            organizationName: "Kunde GmbH",
            paidPlansOnSale: true,
        });

        expect(de.subject).toContain("Pro-Test endet am 15. Dezember 2026");
        expect(trialMail("de", "last-day", { billingUrl: "x", endsAt: START + 14 * DAY, organizationName: "K", paidPlansOnSale: true }).text).toContain("in 24 Stunden, am 15. Dezember 2026");
        expect(de.text).toContain("https://app.example/settings/billing");
        expect(en.subject).toBe("Kunde GmbH: your Pro trial ends in 24 hours");
        expect(en.text).toContain("not deleted");
        expect(en.text).toContain("Reports older than Free keeps are deleted 30 days after the change");
    });

    it("asks nobody to choose a plan while none can be bought, and says what follows instead", () => {
        for (const [locale, asks, later] of [
            ["de", /Plan wählen|bleibt Pro erhalten|Ohne Plan/u, "Pro lässt sich noch nicht buchen"],
            ["en", /Choose a plan|Without a plan/u, "Pro cannot be bought yet"],
        ] as const) {
            for (const kind of ["day11", "last-day"] as const) {
                const { html, text } = trialMail(locale, kind, { billingUrl: "https://app.example/settings/billing", endsAt: START + 14 * DAY, organizationName: "Kunde GmbH", paidPlansOnSale: false });

                expect(text).toContain(later);
                expect(html).toContain(later);
                expect(`${text}${html}`).not.toMatch(asks);
                expect(text).toContain("Free");
            }
        }
    });
});
