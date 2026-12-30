import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it } from "vitest";

import * as activity from "../../lunora/activity";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import * as team from "../../lunora/team";

/** The activity panel's queries: order, pages, what a site and a run see, and who sees support visits. */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const member = { ...owner, orgRole: "member", userId: "u2" };
const viewer = { ...owner, orgRole: "viewer", userId: "u3" };
const stranger = { activeOrganizationId: "org_2", orgRole: "owner", userId: "u9" };

const harness = () => lunoraTest(schema, { shardKey: ORG }).withIdentity(owner);

let current: ReturnType<typeof harness> | undefined;

afterEach(() => {
    current?.close();
    current = undefined;
});

/** Feed rows at increasing times, written as the modules write them. */
const write = async (t: ReturnType<typeof harness>, rows: { action: string; at: number; meta?: Record<string, unknown>; subjectId?: string }[]) => {
    await t.run(async (ctx) => {
        for (const row of rows) {
            await ctx.db.insert("saas_activity", {
                action: row.action,
                actorId: "system",
                createdAt: row.at,
                meta: row.meta ?? {},
                organizationId: ORG,
                subjectType: "site",
                ...(row.subjectId === undefined ? {} : { subjectId: row.subjectId }),
            });
        }
    });
};

describe("forOrganization", () => {
    it("answers newest first, 50 at a time, with the cursor for the next page", async () => {
        const t = (current = harness());

        await write(t, Array.from({ length: 60 }, (_, index) => ({ action: "run.finished", at: 1000 + index })));

        const first = await t.query(activity.forOrganization, {});

        expect(first.entries).toHaveLength(50);
        expect(first.entries[0]?.createdAt).toBe(1059);
        expect(first.next).toBe(1010);

        const second = await t.query(activity.forOrganization, { before: first.next });

        expect(second.entries.map((entry) => entry.createdAt)).toEqual([1009, 1008, 1007, 1006, 1005, 1004, 1003, 1002, 1001, 1000]);
        expect(second.next).toBeUndefined();
    });

    it("shows team, token, support and billing events to owners and admins only, and only the listed meta fields", async () => {
        const t = (current = harness());

        await write(t, [
            { action: "site.created", at: 1, meta: { host: "kunde.example.de", secret: "x" } },
            { action: "support.impersonation_started", at: 2 },
            { action: "mcp.token_created", at: 3 },
            { action: "plan.changed", at: 4, meta: { from: "free", to: "pro" } },
            { action: "member.left", at: 5 },
            { action: "run.started", at: 6, meta: { client: "token:abc", via: "mcp" } },
            { action: "something.unknown", at: 7 },
        ]);

        const all = ["run.started", "member.left", "plan.changed", "mcp.token_created", "support.impersonation_started", "site.created"];

        expect((await t.query(activity.forOrganization, {})).entries.map((entry) => entry.action)).toEqual(all);
        expect((await t.withIdentity(member).query(activity.forOrganization, {})).entries.map((entry) => entry.action)).toEqual(["run.started", "site.created"]);

        const seen = (await t.withIdentity(viewer).query(activity.forOrganization, {})).entries;

        expect(seen.map((entry) => entry.meta)).toEqual([{ via: "mcp" }, { host: "kunde.example.de" }]);
        await expect(t.withIdentity(stranger).query(activity.forOrganization, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
});

describe("forSite and forRun", () => {
    it("a site sees its own entries, and a run the ones that name it", async () => {
        const t = (current = harness());

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "pro" }));

        const siteId = await t.mutation(sites.create, { address: "kunde.example.de", cadence: "weekly", language: "de" });
        const other = await t.mutation(sites.create, { address: "andere.example.de", cadence: "weekly", language: "de" });
        const runId = await t.run(async (ctx) =>
            ctx.db.insert("runs", { findings: [], organizationId: ORG, siteId, startedAt: 5000, state: "complete", trigger: "manual", counts: { high: 1, low: 0, medium: 2 }, diff: { fixed: ["a"], new: ["b", "c"], rulesChanged: false, unchanged: 3 } }),
        );

        await write(t, [
            { action: "run.started", at: 5001, subjectId: String(siteId) },
            { action: "run.finished", at: 6000, meta: { runId: String(runId) }, subjectId: String(siteId) },
            { action: "run.finished", at: 7000, meta: { runId: "another" }, subjectId: String(other) },
        ]);

        const onSite = await t.query(activity.forSite, { siteId });

        // Its own run entries, newest first, next to the site's creation; the other site's run is not there.
        expect(onSite.filter((entry) => entry.action.startsWith("run.")).map((entry) => entry.createdAt)).toEqual([6000, 5001]);
        expect(onSite.some((entry) => entry.action === "site.created")).toBe(true);
        expect(onSite.every((entry) => entry.subjectId === String(siteId))).toBe(true);

        const run = await t.query(activity.forRun, { runId });

        expect(run.entries.map((entry) => entry.action)).toEqual(["run.finished", "run.started"]);
        expect(run.summary).toMatchObject({ counts: { high: 1, medium: 2 }, fixed: 1, new: 2, state: "complete" });
    });
});

describe("tokens dropped with a membership", () => {
    it("is one entry for owners and admins with the count and the member, and no token", async () => {
        const t = (current = harness());

        await t.run((ctx) => ctx.runMutation(team.recordTokensDropped, { count: 3, memberId: "u5", organizationId: ORG }));

        const [entry] = (await t.query(activity.forOrganization, {})).entries;

        expect(entry).toMatchObject({ action: "mcp.tokens_dropped", actorId: "system", meta: { count: 3 }, subjectId: "u5", subjectType: "member" });
        expect(JSON.stringify(entry)).not.toMatch(/key|secret|start/iu);
        expect((await t.withIdentity(member).query(activity.forOrganization, {})).entries).toHaveLength(0);
    });

    it("refuses an entry for another organisation's shard", async () => {
        const t = (current = harness());

        await expect(t.run((ctx) => ctx.runMutation(team.recordTokensDropped, { count: 1, memberId: "u5", organizationId: "org_2" }))).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
});
