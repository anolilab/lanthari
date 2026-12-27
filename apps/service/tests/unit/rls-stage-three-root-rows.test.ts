import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LUNORA_FUNCTIONS } from "../../lunora/_generated/functions";
import * as abuse from "../../lunora/abuse";
import * as billingNotices from "../../lunora/billing-notices";
import * as branding from "../../lunora/branding";
import crons from "../../lunora/crons";
import * as metrics from "../../lunora/metrics";
import * as payment from "../../lunora/payment/index";
import { policies } from "../../lunora/policies/index";
import * as publicChecks from "../../lunora/public-checks";
import * as ratelimit from "../../lunora/ratelimit/index";
import * as sites from "../../lunora/sites";
import schema from "../../lunora/schema";
import * as trials from "../../lunora/trials";

/**
 * The root shard's own tables, through the real functions behind them, reading the ROWS: what a cron deletes, what a hold keeps, what the rate limiter counts. A function the schema
 * refused would not always fail loudly (the callers of these swallow errors), and a cron that fails shows only in a log, so each case starts from rows it seeds and ends on the rows
 * left. The crons are the ones `lunora/crons.ts` registers, found by their function paths.
 *
 * What is not covered: the scheduler's own delivery (the harness calls the function), `session_cleanup.purge` and `retention.*` (they reach better-auth's D1 tables and the `saas_organizations`
 * projection, which the harness has no copy of; `tests/unit/retention.test.ts` runs the latter through a stand-in), and Cloudflare's cron trigger.
 */

vi.mock("cloudflare:workers", () => ({ env: {} }));

const ROOT = "__root__";
const T0 = Date.UTC(2026, 11, 1, 10);
const DAY = 86_400_000;

let opened: { close: () => void }[] = [];

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
});

afterEach(() => {
    for (const t of opened) {
        t.close();
    }

    opened = [];
    vi.useRealTimers();
});

const harness = (shardKey = ROOT) => {
    const t = lunoraTest(schema, { shardKey });

    opened.push(t);

    return t;
};

describe("the crons", () => {
    const jobs = crons.jobs();

    it("are internal functions, each on the system step or an action", () => {
        expect(jobs.length).toBeGreaterThan(0);

        for (const job of jobs) {
            const registered = LUNORA_FUNCTIONS[job.functionPath] as unknown as { kind: string; rls?: { tags: { policies: unknown }[] }; visibility?: string } | undefined;

            expect(registered, job.functionPath).toBeDefined();
            expect(registered!.visibility, job.functionPath).toBe("internal");
            expect(registered!.kind === "action" || registered!.rls?.tags.map((tag) => tag.policies)[0] === policies.system, job.functionPath).toBe(true);
        }
    });

    it("abuse.sweep deletes the counters whose window is over and keeps the others", async () => {
        const t = harness();

        await t.run(async (ctx) => {
            await ctx.db.insert("usage_counters", { count: 3, expiresAt: T0 - 1000, key: "pub:h:203.0.113.9:1" });
            await ctx.db.insert("usage_counters", { count: 1, expiresAt: T0 - 5, key: "org:range:203.0.113.0/24:1" });
            await ctx.db.insert("usage_counters", { count: 2, expiresAt: T0 + DAY, key: "pub:h:203.0.113.9:2" });
        });

        expect(await t.run((ctx) => ctx.runMutation(abuse.sweep, {}))).toEqual({ deleted: 2 });
        expect((await t.run((ctx) => ctx.db.query("usage_counters").collect())).map((row) => row.key)).toEqual(["pub:h:203.0.113.9:2"]);
    });

    it("public_checks.prune deletes the snapshots that expired and keeps the live ones", async () => {
        const t = harness();

        await t.run(async (ctx) => {
            for (const [token, expiresAt] of [["a".repeat(22), T0 - 1], ["b".repeat(22), T0 - DAY], ["c".repeat(22), T0 + DAY]] as const) {
                await ctx.db.insert("public_check_snapshots", { createdAt: T0 - 7 * DAY, expiresAt, json: "{}", locale: "de", origin: "https://beispiel.de", token });
            }
        });

        expect(await t.run((ctx) => ctx.runMutation(publicChecks.prune, {}))).toEqual({ deleted: 2 });
        expect((await t.run((ctx) => ctx.db.query("public_check_snapshots").collect())).map((row) => row.token)).toEqual(["c".repeat(22)]);
    });

    it("metrics.prune deletes the counters of the days past the retention and keeps the recent ones", async () => {
        const t = harness();

        await t.run(async (ctx) => {
            await ctx.db.insert("daily_counters", { count: 4, day: "2020-01-01", metric: "free_check_started" });
            await ctx.db.insert("daily_counters", { count: 7, day: "2026-11-30", metric: "free_check_started" });
        });

        expect(await t.run((ctx) => ctx.runMutation(metrics.prune, {}))).toEqual({ deleted: 1 });
        expect((await t.run((ctx) => ctx.db.query("daily_counters").collect())).map(({ count, day }) => ({ count, day }))).toEqual([{ count: 7, day: "2026-11-30" }]);
    });

    it("trials.prune deletes a long-ended trial with its hosts, and a trial that is still running keeps its own", async () => {
        const t = harness();

        await t.run(async (ctx) => {
            const trial = { locale: "de" as const, startsAt: T0 - 830 * DAY, updatedAt: T0 - 830 * DAY };

            await ctx.db.insert("trials", { ...trial, endsAt: T0 - 800 * DAY, organizationId: "org_old", userId: "u_old" });
            await ctx.db.insert("trials", { ...trial, endsAt: T0 + 5 * DAY, organizationId: "org_live", userId: "u_live" });
            await ctx.db.insert("trial_hosts", { createdAt: T0 - 810 * DAY, host: "alt.example.de", organizationId: "org_old" });
            await ctx.db.insert("trial_hosts", { createdAt: T0 - DAY, host: "neu.example.de", organizationId: "org_live" });
        });

        expect(await t.run((ctx) => ctx.runMutation(trials.prune, {}))).toEqual({ deleted: 1 });
        expect((await t.run((ctx) => ctx.db.query("trials").collect())).map((row) => row.organizationId)).toEqual(["org_live"]);
        expect((await t.run((ctx) => ctx.db.query("trial_hosts").collect())).map((row) => row.host)).toEqual(["neu.example.de"]);
    });
});

describe("the claims and holds of the root shard", () => {
    it("a billing notice is claimed once per incident key, given back, and claimed again", async () => {
        const t = harness();
        const keys = () => t.run((ctx) => ctx.db.query("billing_notices").collect()).then((rows) => rows.map((row) => row.key));

        expect(await t.run((ctx) => ctx.runMutation(billingNotices.claim, { key: "past_due:org_1:sub_1" }))).toBe(true);
        expect(await t.run((ctx) => ctx.runMutation(billingNotices.claim, { key: "past_due:org_1:sub_1" }))).toBe(false);
        expect(await keys()).toEqual(["past_due:org_1:sub_1"]);

        await t.run((ctx) => ctx.runMutation(billingNotices.release, { key: "past_due:org_1:sub_1" }));
        expect(await keys()).toEqual([]);
        expect(await t.run((ctx) => ctx.runMutation(billingNotices.claim, { key: "past_due:org_1:sub_1" }))).toBe(true);
    });

    it("a checkout hold is taken per organisation, handed back for the same price once started, refused for another price, and replaced when it lapsed", async () => {
        const t = harness();
        const holds = () => t.run((ctx) => ctx.db.query("checkout_holds").collect());
        const hold = (priceId: string) => t.run((ctx) => ctx.runMutation(payment.holdCheckout, { priceId, referenceId: "org_1" }));

        const first = (await hold("price_pro")) as { holdId: string; sessionExpiresAt: number };

        expect(await holds()).toMatchObject([{ priceId: "price_pro", referenceId: "org_1" }]);
        expect(first.sessionExpiresAt).toBeGreaterThan(T0);

        // Not started yet: the same hold again, no second row.
        expect(await hold("price_pro")).toMatchObject({ holdId: first.holdId });
        expect(await holds()).toHaveLength(1);

        await t.run((ctx) => ctx.runMutation(payment.settleCheckoutHold, { holdId: first.holdId as never, url: "https://pay.example/session" }));
        expect(await hold("price_pro")).toEqual({ url: "https://pay.example/session" });
        await expect(hold("price_agency")).rejects.toMatchObject({ code: "CONFLICT" });
        expect(await holds()).toMatchObject([{ priceId: "price_pro", url: "https://pay.example/session" }]);

        // Past the hold's end the row is replaced by a fresh one: the lapsed session's URL does not come back.
        vi.setSystemTime(T0 + DAY);

        const next = (await hold("price_agency")) as { holdId: string };

        expect(next.holdId).not.toBe(first.holdId);
        expect(await holds()).toMatchObject([{ priceId: "price_agency" }]);
        expect((await holds())[0]!["url"]).toBeUndefined();
    });
});

describe("the rate limiter's buckets (`ratelimit_buckets`, the one `.public()` table)", () => {
    it("ratelimit.consume writes one bucket per name and key, counts down, and refuses once the bucket is empty", async () => {
        const t = harness();
        const consume = (key: string) => t.run((ctx) => ctx.runMutation(ratelimit.consume, { key, name: "send" }));
        const buckets = () => t.run((ctx) => ctx.db.query("ratelimit_buckets").collect());

        for (let index = 0; index < 10; index += 1) {
            // eslint-disable-next-line no-await-in-loop -- one bucket, one call after the other
            expect(await consume("u_1")).toMatchObject({ ok: true });
        }

        expect(await consume("u_1")).toMatchObject({ ok: false });
        expect(await buckets()).toHaveLength(1);
        expect((await buckets())[0]!.value).toBeLessThan(1);

        // Another key has a bucket of its own.
        expect(await consume("u_2")).toMatchObject({ ok: true });
        expect(await buckets()).toHaveLength(2);
    });

    it("a public function under the tenant step is limited by its own bucket, which no policy of its caller names", async () => {
        const t = lunoraTest(schema, { shardKey: "org_1" }).withIdentity({ activeOrganizationId: "org_1", orgRole: "owner", userId: "u_owner" });

        opened.push(t);
        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: "org_1", plan: "agency" }));

        // `branding.set` allows 30 writes a minute. A refused call rolls its token back with the rest of the mutation, so only calls that go through are counted.
        for (let index = 0; index < 30; index += 1) {
            // eslint-disable-next-line no-await-in-loop -- the bucket must see them one after the other
            await t.mutation(branding.set, { reportName: `Name ${String(index)}` });
        }

        await expect(t.mutation(branding.set, { reportName: "one too many" })).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });

        const rows = await t.run((ctx) => ctx.db.query("ratelimit_buckets").collect());

        expect(rows).toHaveLength(1);
        expect(rows[0]!.key).toContain("u_owner");
        expect(rows[0]!.value).toBeLessThan(1);
        // The rows the 30 writes made are there too: the limiter and the function share one transaction per call, and the 31st left both alone.
        expect((await t.query(branding.get, {})).branding).toMatchObject({ name: "Name 29" });
    });
});
