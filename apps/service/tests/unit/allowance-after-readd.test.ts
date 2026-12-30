import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as alerts from "../../lunora/alerts";
import * as inventory from "../../lunora/inventory";
import * as privacy from "../../lunora/privacy";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { report } from "../support/report";

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const HOST = "kunde.example.de";
const tokens = new Map<string, string>();

const network = (async (input: RequestInfo | URL) => {
    const target = new URL(String(input));

    if (target.hostname === "engine.test") {
        return Response.json({ ms: 5, report: report() });
    }

    if (target.hostname === "cloudflare-dns.com") {
        return Response.json({ Status: 0 });
    }

    const token = tokens.get(target.hostname);

    return target.pathname === "/" && token ? new Response(`<html><head><meta name="lanthari-verify" content="${token}"></head></html>`, { headers: { "content-type": "text/html" } }) : new Response("nope", { status: 404 });
}) as typeof fetch;

const harness = () =>
    lunoraTest(schema, {
        env: { ENGINE_URL: "http://engine.test" },
        fetch: network,
        functions: {
            "alerts:deliverData": alerts.deliverData,
            "inventory:record": inventory.record,
            "privacy:eraseOrganization": privacy.eraseOrganization,
            "runs:eraseSiteRuns": runs.eraseSiteRuns,
            "runs:execute": runs.execute,
            "runs:fail": runs.fail,
            "runs:finish": runs.finish,
            "runs:runTarget": runs.runTarget,
            "runs:scheduled": runs.scheduled,
            "sites:recordVerification": sites.recordVerification,
            "sites:reserveCheck": sites.reserveCheck,
            "sites:verificationTarget": sites.verificationTarget,
            "verification:recheck": verification.recheck,
        },
        shardKey: ORG,
    }).withIdentity(owner);

type Harness = ReturnType<typeof harness>;
let current: Harness | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T10:00:00Z"));
    tokens.clear();
});

afterEach(() => {
    current?.close();
    current = undefined;
    vi.useRealTimers();
});

const settle = async (t: Harness): Promise<void> => {
    for (let round = 0; round < 3; round += 1) {
        await t.scheduler.advance(1000);
    }
};

const addVerified = async (t: Harness) => {
    const siteId = await t.mutation(sites.create, { address: HOST, cadence: "weekly", language: "de" });

    tokens.set(HOST, (await t.query(sites.get, { siteId })).site.verification.token);
    await t.action(verification.check, { siteId });
    await settle(t);

    return siteId;
};

describe("the month's count of checks on request", () => {
    it("still includes the checks of a site that was removed and added again under the same address", async () => {
        const t = (current = harness());

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "pro" }));

        const first = await addVerified(t);

        for (let index = 0; index < 3; index += 1) {
            vi.setSystemTime(Date.now() + 60_000);
            await t.mutation(runs.start, { siteId: first });
            await settle(t);
        }

        expect(await t.query(runs.budget, {})).toEqual({ limit: 30, used: 3 });

        await t.mutation(sites.remove, { siteId: first });
        await settle(t);
        expect(await t.run((ctx) => ctx.db.query("runs").collect())).toHaveLength(0);

        const again = await addVerified(t);

        expect(again).not.toBe(first);
        expect(await t.query(runs.budget, {})).toEqual({ limit: 30, used: 3 });
    });

    it("starts again at zero in the next month, and the old month's row goes with the first check", async () => {
        const t = (current = harness());

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "pro" }));

        const siteId = await addVerified(t);

        await t.mutation(runs.start, { siteId });
        await settle(t);
        expect(await t.query(runs.budget, {})).toEqual({ limit: 30, used: 1 });

        vi.setSystemTime(new Date("2026-12-01T00:00:10Z"));
        expect(await t.query(runs.budget, {})).toEqual({ limit: 30, used: 0 });

        await t.mutation(runs.start, { siteId });
        await settle(t);

        expect(await t.query(runs.budget, {})).toEqual({ limit: 30, used: 1 });
        expect(await t.run((ctx) => ctx.db.query("check_allowance").collect())).toMatchObject([{ month: Date.UTC(2026, 11, 1), used: 1 }]);
    });

    it("counts the checks of the month made before the counter existed: the larger of the counter and the run rows", async () => {
        const t = (current = harness());

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "pro" }));

        const siteId = await addVerified(t);

        await t.run(async (ctx) => {
            for (let index = 0; index < 5; index += 1) {
                await ctx.db.insert("runs", { finishedAt: Date.now(), findings: [], organizationId: ORG, siteId, siteVerified: true, startedAt: Date.now() - 1000 * (index + 1), state: "complete", trigger: "manual" });
            }
        });

        expect(await t.run((ctx) => ctx.db.query("check_allowance").collect())).toHaveLength(0);
        expect(await t.query(runs.budget, {})).toEqual({ limit: 30, used: 5 });

        await t.mutation(runs.start, { siteId });
        await settle(t);

        expect(await t.query(runs.budget, {})).toEqual({ limit: 30, used: 6 });
        expect(await t.run((ctx) => ctx.db.query("check_allowance").collect())).toMatchObject([{ used: 6 }]);
    });

    it("keeps the count when the runs are gone and the counter is the only record", async () => {
        const t = (current = harness());

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "pro" }));

        const siteId = await addVerified(t);

        await t.run((ctx) => ctx.db.insert("check_allowance", { month: Date.UTC(2026, 10, 1), organizationId: ORG, used: 30 }));
        await expect(t.mutation(runs.start, { siteId })).rejects.toMatchObject({ code: "PLAN_LIMIT" });
    });

    it("keeps the count of checks made before the counter existed when their site is removed", async () => {
        const t = (current = harness());

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "pro" }));

        const first = await addVerified(t);

        await t.run(async (ctx) => {
            for (let index = 0; index < 5; index += 1) {
                await ctx.db.insert("runs", { finishedAt: Date.now(), findings: [], organizationId: ORG, siteId: first, siteVerified: true, startedAt: Date.now() - 1000 * (index + 1), state: "complete", trigger: "manual" });
            }
        });
        expect(await t.run((ctx) => ctx.db.query("check_allowance").collect())).toHaveLength(0);

        await t.mutation(sites.remove, { siteId: first });
        await settle(t);
        await addVerified(t);

        expect(await t.query(runs.budget, {})).toEqual({ limit: 30, used: 5 });
    });
});
