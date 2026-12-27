import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import { DOWNGRADE_HISTORY_GRACE_DAYS, holdsAfterChange, keptHistoryDays, NIGHTLY_HISTORY_PRUNE_FROM_MS } from "../../lunora/lib/billing";
import { planById } from "../../lunora/plans";
import { report } from "../support/report";

/**
 * After an organisation falls to a plan with a shorter history, the runs older than the new plan keeps are deleted only
 * `DOWNGRADE_HISTORY_GRACE_DAYS` after the change, so the customer can export them first. Upgrades and unchanged plans behave as before.
 */

const ORG = "org_1";
const DAY = 86_400_000;
const T0 = Date.UTC(2027, 1, 1, 10);
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };

const harness = () => lunoraTest(schema, { queues: ["alertQueue"], shardKey: ORG }).withIdentity(owner);

type Harness = ReturnType<typeof harness>;

let current: Harness | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
});

afterEach(() => {
    current?.close();
    current = undefined;
    vi.useRealTimers();
});

/** The clock at `T0` plus `days`. */
const clock = (days: number): void => {
    vi.setSystemTime(new Date(T0 + days * DAY));
};

const plan = async (t: Harness, id: string, asOf: number): Promise<void> => {
    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf, organizationId: ORG, plan: id }));
};

/** A site with finished runs that started `ages` days before `T0`. Returns the site and the runs, by age. */
const seed = async (t: Harness, ages: number[], site: { host?: string; paused?: boolean } = {}) =>
    t.run(async (ctx) => {
        const host = site.host ?? "kunde.example.de";
        const siteId = await ctx.db.insert("sites", {
            address: `https://${host}`,
            cadence: "monthly",
            createdAt: 1,
            createdBy: "u1",
            host,
            language: "de",
            minAlertSeverity: "low",
            name: "Kunde",
            organizationId: ORG,
            paused: site.paused ?? false,
            recipients: [],
            verification: { state: "verified", token: "t" },
        });
        const byAge = new Map<number, string>();

        for (const age of ages) {
            const startedAt = T0 - age * DAY;
            const runId = await ctx.db.insert("runs", { findings: [], finishedAt: startedAt, organizationId: ORG, siteId, siteVerified: true, startedAt, state: "complete", trigger: "schedule" });

            byAge.set(age, String(runId));
        }

        return { byAge, siteId };
    });

/** A check that finishes now, which prunes the history. Returns the ages (days before `T0`) of the seeded runs that are still there. */
const check = async (t: Harness, siteId: unknown, ages: Map<number, string>): Promise<number[]> => {
    await t.run(async (ctx) => {
        const runId = await ctx.db.insert("runs", { findings: [], organizationId: ORG, siteId: siteId as never, siteVerified: true, startedAt: ctx.now, state: "running", trigger: "schedule" });

        expect(await ctx.runMutation(runs.finish, { organizationId: ORG, report: JSON.stringify(report()), runId })).toBe(true);
    });

    const left = new Set((await t.run((ctx) => ctx.db.query("runs").collect())).map((run) => String(run._id)));

    return [...ages].filter(([, id]) => left.has(id)).map(([age]) => age).toSorted((a, b) => b - a);
};

describe("the pure rule", () => {
    it("keeps the plan's own days without a hold, and the longer ones while a hold runs", () => {
        expect(keptHistoryDays(30, undefined, T0)).toBe(30);
        expect(keptHistoryDays(30, [{ at: T0, days: 365 }], T0 + (DOWNGRADE_HISTORY_GRACE_DAYS - 1) * DAY)).toBe(365);
        expect(keptHistoryDays(30, [{ at: T0, days: 365 }], T0 + DOWNGRADE_HISTORY_GRACE_DAYS * DAY)).toBe(30);
    });

    it("adds a hold for a lower history only, and drops the ones that ran out", () => {
        expect(holdsAfterChange(undefined, 365, 30, T0)).toEqual([{ at: T0, days: 365 }]);
        expect(holdsAfterChange(undefined, 30, 365, T0)).toEqual([]);
        expect(holdsAfterChange(undefined, 365, 365, T0)).toEqual([]);
        expect(holdsAfterChange([{ at: T0, days: 730 }], 365, 30, T0 + 31 * DAY)).toEqual([{ at: T0 + 31 * DAY, days: 365 }]);
    });

    it("is thirty days", () => {
        expect(DOWNGRADE_HISTORY_GRACE_DAYS).toBe(30);
    });
});

describe("the history after a downgrade", () => {
    it("keeps the runs the old plan kept for 30 days, then deletes the ones the new plan does not keep", async () => {
        const t = (current = harness());

        clock(0);
        await plan(t, "pro", 1);

        const { byAge, siteId } = await seed(t, [100, 40, 5]);

        clock(1);
        await plan(t, "free", 2);

        // Inside the grace: nothing of the 365 days is deleted yet.
        clock(1 + DOWNGRADE_HISTORY_GRACE_DAYS - 1);
        expect(await check(t, siteId, byAge)).toEqual([100, 40, 5]);

        // After it: what is older than Free's 30 days goes.
        clock(1 + DOWNGRADE_HISTORY_GRACE_DAYS + 1);
        expect(await check(t, siteId, byAge)).toEqual([]);
    });

    it("deletes at once on a plan that never had more, and keeps what the plan keeps on one that did not fall", async () => {
        const free = (current = harness());

        clock(0);
        await plan(free, "free", 1);

        const first = await seed(free, [100, 40, 20]);

        expect(await check(free, first.siteId, first.byAge)).toEqual([20]);
        free.close();

        const pro = (current = harness());

        await plan(pro, "pro", 1);

        const second = await seed(pro, [100, 40, 20]);

        clock(200);
        expect(await check(pro, second.siteId, second.byAge)).toEqual([100, 40, 20]);
        expect(planById("pro").limits.historyDays).toBe(365);
    });

    it("starts no grace for an upgrade, and the new plan keeps its longer history", async () => {
        const t = (current = harness());

        clock(0);
        await plan(t, "free", 1);
        clock(1);
        await plan(t, "pro", 2);

        const holds = (await t.run((ctx) => ctx.db.query("org_settings").collect()))[0]?.historyHolds;

        expect(holds === undefined || holds.length === 0).toBe(true);
    });

    it("gives each of two downgrades in a row its own deadline, and a push of the same plan again restarts nothing", async () => {
        const t = (current = harness());

        clock(0);
        await plan(t, "agency", 1);

        const { byAge, siteId } = await seed(t, [500, 200, 5]);

        // Agency to Pro on day 0 (the runs older than 365 days are held until day 30), Pro to Free on day 10 (the runs older than 30 days until day 40).
        await plan(t, "pro", 2);
        clock(10);
        await plan(t, "free", 3);

        clock(15);
        expect(await check(t, siteId, byAge)).toEqual([500, 200, 5]);

        // Day 35: the first grace is over, so what Pro would not keep goes; what Free would not keep stays until its own day 40.
        clock(35);
        // The same plan pushed again later is not a new downgrade.
        await plan(t, "free", 4);
        expect(await check(t, siteId, byAge)).toEqual([200, 5]);

        clock(41);
        expect(await check(t, siteId, byAge)).toEqual([]);
    });

    it("starts the grace for a trial that ran out without its job, before the check prunes", async () => {
        const t = (current = harness());

        clock(0);
        await plan(t, "free", 1);

        const { byAge, siteId } = await seed(t, [100, 40, 5]);

        // The trial gives Pro and is enforced as such; its end passes with no job to push the change.
        await t.run((ctx) => ctx.runMutation(sites.applyTrial, { organizationId: ORG, trialEndsAt: T0 + 14 * DAY, version: 1 }));
        clock(20);
        expect(await check(t, siteId, byAge)).toEqual([100, 40, 5]);

        clock(20 + DOWNGRADE_HISTORY_GRACE_DAYS + 1);
        expect(await check(t, siteId, byAge)).toEqual([]);
    });
});

/** The nightly pass over one organisation (`runs.pruneOrganization`), as the root's fan-out starts it on the organisation's shard. */
const night = (t: Harness, after?: string) => t.run((ctx) => ctx.runMutation(runs.pruneOrganization, { organizationId: ORG, ...(after === undefined ? {} : { after }) }));

/** The ages (days before `T0`) of the seeded runs of the given sites that are still there, oldest first. */
const left = async (t: Harness, seeded: { byAge: Map<number, string> }[]): Promise<number[][]> => {
    const ids = new Set((await t.run((ctx) => ctx.db.query("runs").collect())).map((run) => String(run._id)));

    return seeded.map(({ byAge }) => [...byAge].filter(([, id]) => ids.has(id)).map(([age]) => age).toSorted((a, b) => b - a));
};

describe("the nightly pass over every site, paused ones included", () => {
    it("prunes the paused site that no check will ever finish on, once the grace of the downgrade is over", async () => {
        const t = (current = harness());

        clock(0);
        await plan(t, "pro", 1);

        const active = await seed(t, [100, 40, 5], { host: "aktiv.example.de" });
        const paused = await seed(t, [200, 35, 3], { host: "pausiert.example.de", paused: true });

        // The stored report of each run of the paused site, as a finished check keeps it.
        await t.run(async (ctx) => {
            for (const runId of paused.byAge.values()) {
                // eslint-disable-next-line no-await-in-loop -- rows are written one after the other
                await ctx.db.insert("run_reports", { createdAt: 1, json: "{}", organizationId: ORG, runId: runId as never, siteId: paused.siteId as never });
            }
        });
        const reports = () => t.run((ctx) => ctx.db.query("run_reports").collect());

        clock(1);
        await plan(t, "free", 2);

        // Inside the grace: nothing of the 365 days is deleted, on any site.
        clock(1 + DOWNGRADE_HISTORY_GRACE_DAYS - 1);
        await night(t);
        expect(await left(t, [active, paused])).toEqual([[100, 40, 5], [200, 35, 3]]);
        expect(await reports()).toHaveLength(3);

        // After it: Free keeps 30 days, so what is older goes from the paused site as well.
        clock(1 + DOWNGRADE_HISTORY_GRACE_DAYS + 1);
        await night(t);
        // The newest finished run of each site stays: the next check compares with it.
        expect(await left(t, [active, paused])).toEqual([[5], [3]]);
        // The stored reports of the deleted runs of the paused site are gone with them; the kept run keeps its own.
        expect(await reports()).toHaveLength(1);
    });

    it("keeps what the plan keeps, and deletes at once on a plan that never had more", async () => {
        const t = (current = harness());

        clock(0);
        await plan(t, "free", 1);

        const paused = await seed(t, [100, 40, 20], { paused: true });

        await night(t);
        expect(await left(t, [paused])).toEqual([[20]]);

        t.close();

        const pro = (current = harness());

        await plan(pro, "pro", 1);

        const kept = await seed(pro, [400, 100, 40], { paused: true });

        clock(200);
        await night(pro);
        expect(await left(pro, [kept])).toEqual([[100, 40]]);
    });

    it("starts the grace of a trial that ran out without its job before it deletes anything", async () => {
        const t = (current = harness());

        clock(0);
        await plan(t, "free", 1);

        const paused = await seed(t, [100, 40, 5], { paused: true });

        await t.run((ctx) => ctx.runMutation(sites.applyTrial, { organizationId: ORG, trialEndsAt: T0 + 14 * DAY, version: 1 }));
        clock(20);
        await night(t);
        expect(await left(t, [paused])).toEqual([[100, 40, 5]]);

        clock(20 + DOWNGRADE_HISTORY_GRACE_DAYS + 1);
        await night(t);
        expect(await left(t, [paused])).toEqual([[5]]);
    });

    it("finishes a site with more old runs than one batch over follow-up runs, and goes on to the sites behind it", async () => {
        const t = (current = harness());

        clock(0);
        await plan(t, "free", 1);

        const many = await seed(t, Array.from({ length: 120 }, (_, index) => 31 + index), { host: "a.example.de", paused: true });
        const others = [];

        for (const host of ["b", "c", "d", "e", "f", "g", "h"]) {
            // eslint-disable-next-line no-await-in-loop -- one site after the other
            others.push(await seed(t, [90, 3], { host: `${host}.example.de`, paused: true }));
        }

        const first = await night(t);

        expect(first).toMatchObject({ more: true });
        expect((await left(t, [many]))[0]).toHaveLength(70);
        expect(t.scheduler.list().filter((job) => job.functionPath === "runs:pruneOrganization")).toHaveLength(1);
        expect(t.scheduler.list().find((job) => job.functionPath === "runs:pruneOrganization")?.args).toEqual({ organizationId: ORG });

        // The follow-ups run the pass to its end (the 120 old runs, then the sites behind the first five), in the order they were scheduled and with the arguments each was scheduled with.
        const ran = new Set<string>();

        for (;;) {
            const job = t.scheduler.list().find((entry) => entry.functionPath === "runs:pruneOrganization" && !ran.has(entry.id));

            if (job === undefined) {
                break;
            }

            ran.add(job.id);
            // eslint-disable-next-line no-await-in-loop -- each follow-up reads what the one before left
            await night(t, (job.args as { after?: string }).after);
        }

        expect(ran.size).toBeGreaterThan(2);
        expect(await left(t, [many, ...others])).toEqual([[31], ...others.map(() => [3])]);
    });

    it("is the organisation's own shard's job", async () => {
        const other = (current = lunoraTest(schema, { shardKey: "org_2" }));

        await expect(other.run((ctx) => ctx.runMutation(runs.pruneOrganization, { organizationId: ORG }))).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
});

describe("the nightly pass waits for the day the grace of earlier downgrades has run out", () => {
    it("deletes nothing before NIGHTLY_HISTORY_PRUNE_FROM_MS, from any site, and prunes as before from then on", async () => {
        const t = (current = harness());

        // A Free organisation whose paused site still holds two-year-old runs: a downgrade from before the holds were recorded.
        vi.setSystemTime(new Date(NIGHTLY_HISTORY_PRUNE_FROM_MS - DAY));
        await plan(t, "free", 1);

        const old = NIGHTLY_HISTORY_PRUNE_FROM_MS - 400 * DAY;
        const { siteId } = await seed(t, [], { paused: true });

        await t.run(async (ctx) => {
            for (const startedAt of [old, old + DAY, NIGHTLY_HISTORY_PRUNE_FROM_MS - 100 * DAY]) {
                // eslint-disable-next-line no-await-in-loop -- rows are written one after the other
                await ctx.db.insert("runs", { findings: [], finishedAt: startedAt, organizationId: ORG, siteId, siteVerified: true, startedAt, state: "complete", trigger: "schedule" });
            }
        });

        expect(await night(t)).toEqual({ more: false, sites: 0 });
        expect(await t.run((ctx) => ctx.db.query("runs").collect())).toHaveLength(3);
        expect(t.scheduler.list().filter((job) => job.functionPath === "runs:pruneOrganization")).toHaveLength(0);

        vi.setSystemTime(new Date(NIGHTLY_HISTORY_PRUNE_FROM_MS));
        await night(t);
        // The two oldest go; the newest finished run stays.
        expect((await t.run((ctx) => ctx.db.query("runs").collect())).map((run) => run.startedAt)).toEqual([NIGHTLY_HISTORY_PRUNE_FROM_MS - 100 * DAY]);
    });
});

describe("the run a site compares with is never pruned", () => {
    const insert = (t: Harness, siteId: unknown, runs: { age: number; state: "complete" | "failed" | "partial" }[]) =>
        t.run(async (ctx) => {
            const ids = new Map<number, string>();

            for (const { age, state } of runs) {
                const startedAt = T0 - age * DAY;

                // eslint-disable-next-line no-await-in-loop -- rows are written one after the other
                ids.set(age, String(await ctx.db.insert("runs", { findings: [], finishedAt: startedAt, organizationId: ORG, siteId: siteId as never, siteVerified: true, startedAt, state, trigger: "schedule" })));
            }

            return ids;
        });
    const ages = async (t: Harness): Promise<number[]> => (await t.run((ctx) => ctx.db.query("runs").collect())).map((run) => Math.round((T0 - run.startedAt) / DAY)).toSorted((a, b) => b - a);

    it("keeps the only finished run of a paused site that is older than the plan keeps", async () => {
        const t = (current = harness());

        clock(0);
        await plan(t, "free", 1);

        const { siteId } = await seed(t, [], { paused: true });

        await insert(t, siteId, [{ age: 100, state: "complete" }]);
        await night(t);
        expect(await ages(t)).toEqual([100]);
    });

    it("keeps the last finished run of a site whose newest runs failed, and the run `lastRun` points at", async () => {
        const t = (current = harness());

        clock(0);
        await plan(t, "free", 1);

        const { siteId } = await seed(t, []);
        const ids = await insert(t, siteId, [
            { age: 200, state: "complete" },
            { age: 150, state: "failed" },
            { age: 120, state: "complete" },
            { age: 90, state: "failed" },
            { age: 60, state: "failed" },
        ]);

        // Nothing newer than the cutoff: the 120-day run is the newest finished one. The run `lastRun` names stays too, finished or not.
        await t.run((ctx) => ctx.db.patch("sites", siteId as never, { lastRun: { at: T0 - 150 * DAY, newCount: 0, partial: false, runId: ids.get(150) as never, state: "failed" } }));
        await night(t);
        expect(await ages(t)).toEqual([150, 120]);
    });
});
