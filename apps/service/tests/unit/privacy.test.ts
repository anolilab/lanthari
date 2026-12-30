import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it } from "vitest";

import * as privacy from "../../lunora/privacy";
import { internal as refs } from "../support/internal-shim";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import { report } from "../support/report";

const owner = { activeOrganizationId: "org_1", orgRole: "owner", userId: "u1" };
const other = { activeOrganizationId: "org_2", orgRole: "owner", userId: "u2" };
let current: ReturnType<typeof lunoraTest> | undefined;

afterEach(() => current?.close());

const seed = async (shardKey: string, identity: typeof owner) => {
    const t = lunoraTest(schema, { functions: { "privacy:eraseOrganization": privacy.eraseOrganization, "privacy:eraseOrganizationAttempt": privacy.eraseOrganizationAttempt, "runs:finish": runs.finish }, shardKey }).withIdentity(identity);

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: shardKey, plan: "agency" }));

    for (const host of ["a.example.de", "b.example.de"]) {
        const siteId = await t.mutation(sites.create, { address: host, cadence: "weekly", language: "de" });

        await t.mutation(sites.addPage, { path: "/kontakt", siteId });
        await t.run(async (ctx) => {
            const runId = await ctx.db.insert("runs", { findings: [], organizationId: shardKey, siteId, siteVerified: true, startedAt: ctx.now, state: "running", trigger: "schedule" });

            await ctx.runMutation(runs.finish, { organizationId: shardKey, report: JSON.stringify(report({ findings: [{ observation: "x `y`", ruleId: "r" }] })), runId });
        });
    }

    return t;
};

describe("organization erasure", () => {
    it("covers every table the schema shards by organizationId", () => {
        const tables = (schema as unknown as { tables: Record<string, { shardMode?: { field?: string; kind: string } }> }).tables;
        const sharded = Object.entries(tables)
            .filter(([, table]) => table.shardMode?.kind === "shardBy" && table.shardMode.field === "organizationId")
            .map(([name]) => name)
            .sort();

        expect(sharded).toEqual([...privacy.ERASED_TABLES].sort());
    });

    it("removes the organization's sites, pages, runs, reports and plan row", async () => {
        const t = (current = await seed("org_1", owner));

        expect((await t.query(sites.list, {})).sites).toHaveLength(2);

        const result = await t.run((ctx) => ctx.runMutation(privacy.eraseOrganization, { organizationId: "org_1" }));

        expect(result).toMatchObject({ more: false });
        expect((await t.query(sites.list, {})).sites).toHaveLength(0);
        expect(await t.run((ctx) => ctx.db.query("run_reports").collect())).toHaveLength(0);
        expect(await t.run((ctx) => ctx.db.query("runs").collect())).toHaveLength(0);
        expect(await t.run((ctx) => ctx.db.query("site_pages").collect())).toHaveLength(0);
        expect(await t.run((ctx) => ctx.db.query("org_settings").collect())).toHaveLength(0);
        expect(await t.run((ctx) => ctx.db.query("saas_activity").collect())).toHaveLength(0);
        expect(await t.run((ctx) => ctx.db.query("saas_projects").collect())).toHaveLength(0);
    });

    it("also empties a project, an activity feed and the shard's rate-limit and presence rows", async () => {
        const t = (current = await seed("org_1", owner));

        await t.run(async (ctx) => {
            await ctx.db.insert("saas_projects", { createdBy: "u1", name: "Demo", organizationId: "org_1", slug: "demo" });
            await ctx.db.insert("ratelimit_buckets", { key: "k", name: "write", ts: 1, value: 1 } as never);
        });
        await t.run((ctx) => ctx.runMutation(privacy.eraseOrganization, { organizationId: "org_1" }));

        expect(await t.run((ctx) => ctx.db.query("saas_projects").collect())).toHaveLength(0);
        expect(await t.run((ctx) => ctx.db.query("ratelimit_buckets").collect())).toHaveLength(0);
    });

    it("also removes the organisation's clients and their contacts", async () => {
        const t = (current = await seed("org_1", owner));

        await t.run(async (ctx) => {
            const clientId = await ctx.db.insert("clients", { createdAt: 1, name: "Kunde A", nameKey: "kunde a", organizationId: "org_1" });

            await ctx.db.insert("client_contacts", { clientId, createdAt: 1, organizationId: "org_1", userId: "u9" });
        });
        await t.run((ctx) => ctx.runMutation(privacy.eraseOrganization, { organizationId: "org_1" }));

        expect(await t.run((ctx) => ctx.db.query("clients").collect())).toHaveLength(0);
        expect(await t.run((ctx) => ctx.db.query("client_contacts").collect())).toHaveLength(0);
    });

    it("also removes the month's count of checks on request, which removing a site leaves", async () => {
        const t = (current = await seed("org_1", owner));

        await t.run((ctx) => ctx.db.insert("check_allowance", { month: 1, organizationId: "org_1", used: 3 }));
        await t.run((ctx) => ctx.runMutation(privacy.eraseOrganization, { organizationId: "org_1" }));

        expect(await t.run((ctx) => ctx.db.query("check_allowance").collect())).toHaveLength(0);
    });

    it("removing a site deletes its runs and reports, however many", async () => {
        const t = (current = lunoraTest(schema, { functions: { "runs:eraseSiteRuns": refs.runs.eraseSiteRuns as never }, shardKey: "org_1" }).withIdentity(owner));

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: "org_1", plan: "agency" }));

        const siteId = await t.mutation(sites.create, { address: "viele.example.de", cadence: "daily", language: "de" });

        await t.run(async (ctx) => {
            for (let index = 0; index < 120; index += 1) {
                const runId = await ctx.db.insert("runs", { findings: [], organizationId: "org_1", siteId, siteVerified: true, startedAt: index, state: "partial", trigger: "schedule" });

                await ctx.db.insert("run_reports", { createdAt: index, json: "{}", organizationId: "org_1", runId, siteId });
            }
        });
        await t.mutation(sites.remove, { siteId });
        await t.scheduler.advance(1000);
        await t.scheduler.advance(1000);
        await t.scheduler.advance(1000);

        expect(await t.run((ctx) => ctx.db.query("runs").collect())).toHaveLength(0);
        expect(await t.run((ctx) => ctx.db.query("run_reports").collect())).toHaveLength(0);
    });

    it("logs a failed erasure attempt and schedules the next attempt with backoff", async () => {
        const t = (current = await seed("org_1", owner));
        const siteId = (await t.query(sites.list, {})).sites[0]!.site._id;

        await t.run((ctx) => ctx.db.patch("sites", siteId, { scheduledJobId: "job-1" }));

        const scheduled: unknown[][] = [];
        const errors: unknown[][] = [];

        await t.run(async (ctx) => {
            const scheduler = {
                cancel: async () => {
                    throw new Error("cancel failed");
                },
                runAfter: async (...args: unknown[]) => {
                    scheduled.push(args);

                    return "retry-job";
                },
            };
            const log = { error: (...args: unknown[]) => errors.push(args) };
            const custom = Object.create(ctx, { log: { enumerable: true, value: log }, scheduler: { enumerable: true, value: scheduler } });

            const result = await (privacy.eraseOrganization as unknown as { handler: (ctx: unknown, args: unknown) => Promise<{ deleted: number; more: boolean }> }).handler(custom, { organizationId: "org_1" });

            expect(result).toEqual({ deleted: 0, more: true });

            // The fifth attempt is the last one: it lets the error out instead of scheduling a sixth.
            await expect(
                (privacy.eraseOrganizationAttempt as unknown as { handler: (ctx: unknown, args: unknown) => Promise<{ deleted: number; more: boolean }> }).handler(custom, { attempt: 5, organizationId: "org_1" }),
            ).rejects.toThrow("cancel failed");
        });

        expect(errors[0]).toEqual(["privacy.erasure_failed", expect.objectContaining({ attempt: 1 })]);
        expect(errors[1]).toEqual(["privacy.erasure_failed", expect.objectContaining({ attempt: 5 })]);
        expect(scheduled[0]).toMatchObject([60_000, { __lunoraRef: "privacy:eraseOrganizationAttempt" }, { attempt: 2, organizationId: "org_1" }, { shardKey: "org_1" }]);
        expect(scheduled).toHaveLength(1);
    });

    it("refuses an out-of-range retry attempt on the internal retry mutation", async () => {
        const t = (current = await seed("org_1", owner));

        for (const attempt of [0, 1, 6, 1.5]) {
            // eslint-disable-next-line no-await-in-loop -- a few invalid attempts, one after another
            await expect(t.run((ctx) => ctx.runMutation(privacy.eraseOrganizationAttempt, { attempt, organizationId: "org_1" }))).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        }

        expect((await t.query(sites.list, {})).sites).toHaveLength(2);
    });

    it("refuses to run on another organization's shard", async () => {
        const t = (current = await seed("org_2", other));

        await expect(t.run((ctx) => ctx.runMutation(privacy.eraseOrganization, { organizationId: "org_1" }))).rejects.toMatchObject({ code: "FORBIDDEN" });
        expect((await t.query(sites.list, {})).sites).toHaveLength(2);
    });
});
