import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it, vi } from "vitest";

import { action, v } from "#lunora/_generated/server.js";
import * as assignees from "../../lunora/assignees";
import * as findings from "../../lunora/findings";
import * as ratelimit from "../../lunora/ratelimit";
import schema from "../../lunora/schema";

/** The `assign` action's two refusals: a role that may not triage, and an assignee who is not a member of the organisation. */

const members = vi.hoisted(() => ({ calls: [] as unknown[], ids: new Set<string>() }));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("../../lunora/auth/index", () => ({
    getAuth: () => ({
        $context: Promise.resolve({
            adapter: {
                findOne: async (query: { where: { field: string; value: string }[] }) => {
                    members.calls.push(query);

                    const user = query.where.find((clause) => clause.field === "userId")?.value;

                    return user !== undefined && members.ids.has(user) ? { id: user } : null;
                },
            },
        }),
    }),
}));

const ORG = "org_1";
const KEY = "seo-title|https://kunde.example.de/";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const viewer = { ...owner, orgRole: "viewer", userId: "u3" };

/** A public door onto `assignees.assign`, because the harness only calls it through another function. */
const callAssign = action
    .input({ anchor: v.string(), assigneeId: v.union(v.string(), v.null()), siteId: v.id("sites") })
    .action(async ({ args, ctx }): Promise<{ assigneeId: string | null }> => ctx.runAction(assignees.assign, args));

const harness = () =>
    lunoraTest(schema, {
        functions: { "findings:applyAssignee": findings.applyAssignee, "ratelimit:readBucket": ratelimit.readBucket, "ratelimit:writeBucket": ratelimit.writeBucket },
        shardKey: ORG,
    });

let current: ReturnType<typeof harness> | undefined;

afterEach(() => {
    current?.close();
    current = undefined;
    members.calls.length = 0;
    members.ids.clear();
});

const seeded = async () => {
    const t = (current = harness());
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
            findings: [{ group: "seo", key: KEY, ruleId: "seo-title", severity: "low", title: "B" }],
            organizationId: ORG,
            siteId: id,
            siteVerified: true,
            startedAt: 1,
            state: "complete",
            trigger: "manual",
        });

        return id;
    });
    const assigned = async () => (await t.withIdentity(owner).query(findings.list, { siteId })).find((row) => row.anchor === KEY)?.assigneeId ?? null;

    return { assigned, siteId, t };
};

describe("assigning through the action", () => {
    it("refuses a viewer before it looks anyone up, and writes nothing", async () => {
        const { assigned, siteId, t } = await seeded();

        members.ids.add("u2");
        await expect(t.withIdentity(viewer).action(callAssign, { anchor: KEY, assigneeId: "u2", siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.withIdentity(viewer).action(callAssign, { anchor: KEY, assigneeId: null, siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
        expect(members.calls).toHaveLength(0);
        expect(await assigned()).toBeNull();
    });

    it("refuses an assignee who is not a member of the organisation, and writes nothing", async () => {
        const { assigned, siteId, t } = await seeded();

        await expect(t.withIdentity(owner).action(callAssign, { anchor: KEY, assigneeId: "stranger", siteId })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        expect(members.calls).toHaveLength(1);
        expect(members.calls[0]).toMatchObject({ model: "member", where: [{ field: "organizationId", value: ORG }, { field: "userId", value: "stranger" }] });
        expect(await assigned()).toBeNull();
    });

    it("assigns a member, and clears with null without a membership lookup", async () => {
        const { assigned, siteId, t } = await seeded();

        members.ids.add("u2");
        await expect(t.withIdentity(owner).action(callAssign, { anchor: KEY, assigneeId: "u2", siteId })).resolves.toEqual({ assigneeId: "u2" });
        expect(await assigned()).toBe("u2");

        members.calls.length = 0;
        await expect(t.withIdentity(owner).action(callAssign, { anchor: KEY, assigneeId: null, siteId })).resolves.toEqual({ assigneeId: null });
        expect(members.calls).toHaveLength(0);
        expect(await assigned()).toBeNull();
    });
});
