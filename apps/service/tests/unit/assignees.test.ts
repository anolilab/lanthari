import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it } from "vitest";

import * as activity from "../../lunora/activity";
import * as findings from "../../lunora/findings";
import { applyAcross } from "../../lunora/lib/across";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";

/** Assigning a finding to a member: the write, the filter, the status staying put, and the clear when a member leaves. */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const KEY_A = "technical-security-headers-missing|https://kunde.example.de/";
const KEY_B = "seo-title|https://kunde.example.de/b";

const harness = (shardKey = ORG) => lunoraTest(schema, { functions: { "findings:clearAssignee": findings.clearAssignee }, shardKey }).withIdentity(owner);

let current: ReturnType<typeof harness> | undefined;

afterEach(() => {
    current?.close();
    current = undefined;
});

/** A site whose latest run shows two findings, A and B. */
const seeded = async () => {
    const t = (current = harness());

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "pro" }));

    const siteId = await t.run(async (ctx) => {
        const id = await ctx.db.insert("sites", {
            address: "https://kunde.example.de",
            cadence: "weekly",
            createdAt: 1,
            createdBy: "u1",
            host: "kunde.example.de",
            language: "de",
            minAlertSeverity: "low",
            name: "Kunde",
            organizationId: ORG,
            paused: false,
            recipients: [],
            verification: { state: "verified", token: "t" },
        });

        await ctx.db.insert("runs", {
            findings: [
                { group: "technical", key: KEY_A, ruleId: "technical-security-headers-missing", severity: "high", title: "A" },
                { group: "seo", key: KEY_B, ruleId: "seo-title", severity: "low", title: "B" },
            ],
            organizationId: ORG,
            siteId: id,
            siteVerified: true,
            startedAt: 1,
            state: "complete",
            trigger: "manual",
        });

        return id;
    });

    const assign = (anchor: string, assigneeId: string | null, userId = "u1") =>
        t.run((ctx) => ctx.runMutation(findings.applyAssignee, { anchor, assigneeId, organizationId: ORG, siteId, userId, via: "web" }));
    const row = async (anchor: string) => (await t.query(findings.list, { siteId })).find((entry) => entry.anchor === anchor);

    return { assign, row, siteId, t };
};

describe("assigning", () => {
    it("creates an open state with the assignee when the finding has none, and leaves the status of one that has", async () => {
        const { assign, row, siteId, t } = await seeded();

        await assign(KEY_A, "u2");
        expect(await row(KEY_A)).toMatchObject({ assigneeId: "u2", status: "open" });

        await t.mutation(findings.setStatus, { anchor: KEY_B, siteId, status: "ignored" });
        await assign(KEY_B, "u2");
        expect(await row(KEY_B)).toMatchObject({ assigneeId: "u2", status: "ignored" });

        // And the other way round: a new status keeps the assignee.
        await t.mutation(findings.setStatus, { anchor: KEY_A, siteId, status: "fixed" });
        expect(await row(KEY_A)).toMatchObject({ assigneeId: "u2", status: "fixed" });
    });

    it("reassigns and unassigns, and writes each change to the feed without the person's name", async () => {
        const { assign, row, t } = await seeded();

        await assign(KEY_A, "u2");
        await assign(KEY_A, "u3");
        expect(await row(KEY_A)).toMatchObject({ assigneeId: "u3" });
        await assign(KEY_A, null);
        expect(await row(KEY_A)).toMatchObject({ assigneeId: null, status: "open" });

        const entries = (await t.query(activity.forOrganization, {})).entries.filter((entry) => entry.action.startsWith("finding.") && entry.action.endsWith("assigned"));

        expect(entries.map((entry) => entry.action).sort()).toEqual(["finding.assigned", "finding.assigned", "finding.unassigned"]);
        expect(entries.find((entry) => entry.action === "finding.unassigned")?.meta).toEqual({ anchor: KEY_A, via: "web" });
    });

    it("writes nothing for a change that changes nothing", async () => {
        const { assign, t } = await seeded();

        await assign(KEY_A, null);
        await assign(KEY_A, "u2");
        await assign(KEY_A, "u2");

        const entries = (await t.query(activity.forOrganization, {})).entries.filter((entry) => entry.action === "finding.assigned");

        expect(entries).toHaveLength(1);
    });

    it("refuses an anchor that is not a finding of the latest run", async () => {
        const { assign } = await seeded();

        await expect(assign("typo|x", "u2")).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("only runs on the organisation's own shard", async () => {
        const { siteId } = await seeded();
        const other = harness("org_2");

        try {
            await expect(other.run((ctx) => ctx.runMutation(findings.applyAssignee, { anchor: KEY_A, assigneeId: "u2", organizationId: ORG, siteId, userId: "u1", via: "web" }))).rejects.toMatchObject({ code: "FORBIDDEN" });
            await expect(other.run((ctx) => ctx.runMutation(findings.clearAssignee, { organizationId: ORG, userId: "u2" }))).rejects.toMatchObject({ code: "FORBIDDEN" });
        } finally {
            other.close();
        }
    });
});

describe("the list across websites and its filter", () => {
    it("carries the assignee, and the filter picks one member, nobody, or everyone", async () => {
        const { assign, t } = await seeded();

        await assign(KEY_A, "u2");

        const rows = await t.query(findings.across, {});

        expect(rows.find((row) => row.anchor === KEY_A)?.assigneeId).toBe("u2");
        expect(rows.find((row) => row.anchor === KEY_B)?.assigneeId).toBeNull();
        expect(applyAcross(rows, {}).map((row) => row.anchor).sort()).toEqual([KEY_A, KEY_B].sort());
        expect(applyAcross(rows, { assignee: "u2" }).map((row) => row.anchor)).toEqual([KEY_A]);
        expect(applyAcross(rows, { assignee: "none" }).map((row) => row.anchor)).toEqual([KEY_B]);
        expect(applyAcross(rows, { assignee: "u9" })).toEqual([]);
    });

    it("the CSV of the list takes the same assignee filter", async () => {
        const { assign, t } = await seeded();

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 2, organizationId: ORG, plan: "agency" }));
        await assign(KEY_A, "u2");

        // The seeded run has no stored report, so no row can be written for it; the filter is what matters here: it must not throw.
        await expect(t.query(findings.exportAcross, { assignee: "u2", locale: "de" })).resolves.toMatchObject({ filename: expect.stringMatching(/\.csv$/) });
    });
});

describe("a member leaves", () => {
    it("is taken off every finding they were assigned to, and the findings keep their status", async () => {
        const { assign, row, siteId, t } = await seeded();

        await assign(KEY_A, "u2");
        await assign(KEY_B, "u2");
        await t.mutation(findings.setStatus, { anchor: KEY_B, siteId, status: "ignored" });
        await assign(KEY_A, "u3");
        await assign(KEY_A, "u2");

        await expect(t.run((ctx) => ctx.runMutation(findings.clearAssignee, { organizationId: ORG, userId: "u2" }))).resolves.toEqual({ cleared: 2 });
        expect(await row(KEY_A)).toMatchObject({ assigneeId: null, status: "open" });
        expect(await row(KEY_B)).toMatchObject({ assigneeId: null, status: "ignored" });
    });

    it("leaves other members' assignments alone", async () => {
        const { assign, row, t } = await seeded();

        await assign(KEY_A, "u2");
        await assign(KEY_B, "u3");
        await t.run((ctx) => ctx.runMutation(findings.clearAssignee, { organizationId: ORG, userId: "u2" }));
        expect(await row(KEY_B)).toMatchObject({ assigneeId: "u3" });
    });

    it("continues with the next batch when there are more than one batch of assignments", async () => {
        const { t } = await seeded();
        const siteId = (await t.query(sites.list, {})).sites[0]!.site._id;

        await t.run(async (ctx) => {
            for (let index = 0; index < 120; index += 1) {
                await ctx.db.insert("finding_states", { actorId: "u1", anchor: `rule-${index}|x`, assigneeId: "u2", createdAt: 1, organizationId: ORG, ruleId: `rule-${index}`, siteId, status: "open", updatedAt: 1 });
            }
        });

        await expect(t.run((ctx) => ctx.runMutation(findings.clearAssignee, { organizationId: ORG, userId: "u2" }))).resolves.toEqual({ cleared: 100 });
        await t.scheduler.advance(1000);

        const left = await t.run(async (ctx) => (await ctx.db.query("finding_states").withIndex("byOrgAssignee", (q) => q.eq("organizationId", ORG).eq("assigneeId", "u2")).collect()).length);

        expect(left).toBe(0);
    });
});
