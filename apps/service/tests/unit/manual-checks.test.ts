import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as activity from "../../lunora/activity";
import { dueAt, isDue, summarize } from "../../lunora/lib/manual-checks";
import { MANUAL_CRITERIA, MANUAL_TOPICS } from "../../lunora/lib/manual-criteria";
import * as manualChecks from "../../lunora/manual-checks";
import * as privacy from "../../lunora/privacy";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";

/** The guided manual tests: recording, the twelve months, who may, and that none of it touches the engine's counts. */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const member = { ...owner, orgRole: "member", userId: "u2" };
const viewer = { ...owner, orgRole: "viewer", userId: "u3" };
const agent = { ...owner, mcpClient: "oauth:client", mcpScopes: "lanthari:read lanthari:write" };
const DAY = 24 * 3_600_000;

const harness = (shardKey = ORG) =>
    lunoraTest(schema, { functions: { "manual_checks:clearTester": manualChecks.clearTester, "privacy:eraseOrganization": privacy.eraseOrganization, "runs:eraseSiteRuns": runs.eraseSiteRuns }, shardKey }).withIdentity(owner);

let current: ReturnType<typeof harness> | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));
});

afterEach(() => {
    current?.close();
    current = undefined;
    vi.useRealTimers();
});

/** A site of the organisation on `plan`, with one finished run that shows one finding. */
const seeded = async (plan = "pro", organizationId = ORG) => {
    const t = (current = harness(organizationId));

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId, plan }));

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
            organizationId,
            paused: false,
            recipients: [],
            verification: { state: "verified", token: "t" },
        });

        await ctx.db.insert("runs", {
            counts: { high: 1, low: 0, medium: 0 },
            findings: [{ group: "technical", key: "a", ruleId: "a", severity: "high", title: "A" }],
            organizationId,
            siteId: id,
            siteVerified: true,
            startedAt: 1,
            state: "complete",
            trigger: "manual",
        });

        return id;
    });

    return { siteId, t };
};

const rows = (t: NonNullable<typeof current>) => t.run((ctx) => ctx.db.query("manual_checks").collect());

describe("the criteria list", () => {
    it("has three to six steps, a pass line and a link slug for every criterion, in both languages", () => {
        for (const criterion of MANUAL_CRITERIA) {
            for (const language of ["de", "en"] as const) {
                const text = criterion[language];

                expect(text.steps.length, `${criterion.id} ${language}`).toBeGreaterThanOrEqual(3);
                expect(text.steps.length, `${criterion.id} ${language}`).toBeLessThanOrEqual(6);
                expect(text.title.length, `${criterion.id} ${language}`).toBeGreaterThan(0);
                expect(text.pass.length, `${criterion.id} ${language}`).toBeGreaterThan(0);
            }

            expect(criterion.slug).toMatch(/^[a-z-]+$/);
            expect(MANUAL_TOPICS).toContain(criterion.topic);
        }

        expect(new Set(MANUAL_CRITERIA.map((criterion) => criterion.id)).size).toBe(MANUAL_CRITERIA.length);
    });
});

describe("the corrected guides", () => {
    const guide = (id: string) => MANUAL_CRITERIA.find((entry) => entry.id === id);

    it("measure contrast only where nothing else shows a control, and name the exceptions (1.4.11)", () => {
        expect(guide("1.4.11")?.de.pass).toContain("Ein Rand zählt nur, wenn sonst nichts");
        expect(guide("1.4.11")?.en.pass).toContain("A border counts only when nothing else");
        expect(guide("1.4.11")?.en.pass).toContain("Disabled controls");
    });

    it("ask for a single pointer without dragging, and do not take arrow keys as the alternative (2.5.7)", () => {
        expect(guide("2.5.7")?.en.pass).toContain("single pointer without dragging");
        expect(guide("2.5.7")?.en.steps.join(" ")).toContain("Arrow keys alone are not enough");
        expect(guide("2.5.7")?.de.steps.join(" ")).toContain("Pfeiltasten allein genügen hier nicht");
    });

    it("say what the criterion says: labels that exist (2.4.6), a relative order (3.2.3), changing data and test answers (3.3.4)", () => {
        expect(guide("2.4.6")?.en.pass).toContain("Where headings and labels exist");
        expect(guide("2.4.6")?.en.pass).toContain("3.3.2");
        expect(guide("3.2.3")?.en.pass).toContain("relative order");
        expect(guide("3.2.3")?.de.pass).toContain("zusätzliche Punkte dazwischen sind erlaubt");
        expect(guide("3.3.4")?.en.pass).toContain("submit test answers");
        expect(guide("3.3.4")?.de.pass).toContain("Testantworten");
    });

    it("keep to what the second review of the guides found (2.1.1, 1.3.1, 1.4.4, 2.2.1, 2.4.4, 2.2.2, 1.4.11, 3.3.4, 1.4.12, 1.4.1, 2.4.6)", () => {
        const text = (id: string) => JSON.stringify(guide(id));

        expect(text("2.1.1")).toContain("freehand drawing or a signature");
        expect(text("2.1.1")).toContain("arrow keys, Tab, Enter or Space");
        expect(text("2.1.1")).toContain("If so, that is a failure.");
        expect(text("1.3.1")).toContain("not announcing an emphasis is not a failure");
        expect(text("1.4.4")).toContain("normal page zoom of the browser");
        expect(text("1.4.4")).not.toContain("only the text");
        expect(text("2.2.1")).toContain("20 seconds or more to prolong it with one simple action");
        expect(text("2.4.4")).toContain("the table cell with its header, or the heading above");
        expect(text("2.4.4")).toContain("only when their surroundings do not tell them apart");
        expect(text("2.2.2")).toContain("that an activity needs in order to work is excluded");
        expect(text("1.4.11")).toContain("graphics whose particular look is essential");
        expect(text("3.3.4")).toContain("data the person can change or delete themselves");
        expect(text("3.3.4")).toContain("Daten ändern oder löschen, die die Person selbst ändern oder löschen kann");
        expect(text("3.3.4")).toContain("review, correct and confirm");
        expect(text("1.4.12")).toContain("0.12");
        expect(text("1.4.12")).toContain("Writing systems that have no use for one of these properties");
        expect(text("1.4.1")).toContain("links in running text show a cue other than colour");
        expect(text("2.4.6")).toContain("Labels do not have to be unique");
    });

    it("cover thirteen criteria that a rule or a browser probe checks in part, each saying which part, in both languages", () => {
        const partial = MANUAL_CRITERIA.filter((entry) => entry.automated !== undefined).map((entry) => entry.id);

        expect(partial.toSorted()).toStrictEqual(["1.3.1", "1.4.1", "1.4.10", "1.4.12", "1.4.4", "2.1.1", "2.2.1", "2.2.2", "2.4.3", "2.4.4", "2.4.7", "3.3.2", "4.1.2"]);
        expect(MANUAL_CRITERIA).toHaveLength(44);
    });
});

describe("recording", () => {
    it("stores the result with the tester, replaces it on a second record and writes the feed without the note", async () => {
        const { siteId, t } = await seeded();

        await expect(t.mutation(manualChecks.record, { criterion: "2.1.2", note: "Der Dialog fängt den Fokus", pagePath: "/kontakt", result: "fail", siteId })).resolves.toStrictEqual({ result: "fail" });
        expect(await rows(t)).toMatchObject([{ criterion: "2.1.2", note: "Der Dialog fängt den Fokus", pagePath: "/kontakt", result: "fail", testerId: "u1" }]);

        vi.setSystemTime(new Date("2026-12-02T10:00:00Z"));
        await t.withIdentity(member).mutation(manualChecks.record, { criterion: "2.1.2", result: "pass", siteId });

        const after = await rows(t);

        expect(after).toHaveLength(1);
        expect(after[0]).toMatchObject({ note: null, pagePath: null, result: "pass", testedAt: Date.parse("2026-12-02T10:00:00Z"), testerId: "u2" });

        const entries = (await t.query(activity.forOrganization, {})).entries.filter((entry) => entry.action === "manual_check.recorded");

        expect(entries.map((entry) => entry.meta)).toStrictEqual([
            { criterion: "2.1.2", result: "pass" },
            { criterion: "2.1.2", result: "fail" },
        ]);
        expect(JSON.stringify(entries)).not.toContain("Dialog");
    });

    it("lists the entries of the site with the member who recorded each", async () => {
        const { siteId, t } = await seeded();

        await t.mutation(manualChecks.record, { criterion: "1.4.10", result: "pass", siteId });

        const { entries, now } = await t.query(manualChecks.list, { siteId });

        expect(now).toBe(Date.now());
        expect(entries).toStrictEqual([{ criterion: "1.4.10", due: false, note: null, pagePath: null, result: "pass", testedAt: Date.now(), testerId: "u1" }]);
    });

    it("refuses a viewer, an agent, a free plan, an unknown criterion, a page of another site and a site of another organisation", async () => {
        const { siteId, t } = await seeded();

        await expect(t.withIdentity(viewer).mutation(manualChecks.record, { criterion: "2.1.2", result: "pass", siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.withIdentity(agent).mutation(manualChecks.record, { criterion: "2.1.2", result: "pass", siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.mutation(manualChecks.record, { criterion: "1.1.1", result: "pass", siteId })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        await expect(t.mutation(manualChecks.record, { criterion: "2.1.2", pagePath: "https://other.example.com/x", result: "pass", siteId })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        await expect(t.withIdentity({ ...owner, activeOrganizationId: "org_2" }).mutation(manualChecks.record, { criterion: "2.1.2", result: "pass", siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
        expect(await rows(t)).toHaveLength(0);
        await expect(t.withIdentity(viewer).query(manualChecks.list, { siteId })).resolves.toStrictEqual({ entries: [], now: Date.now() });
    });

    it("is part of the paid plans only", async () => {
        const { siteId, t } = await seeded("free");

        await expect(t.mutation(manualChecks.record, { criterion: "2.1.2", result: "pass", siteId })).rejects.toMatchObject({ code: "PLAN_LIMIT" });
        expect(await rows(t)).toHaveLength(0);
    });

    it("changes no count of the engine: not the run's, not the website's", async () => {
        const { siteId, t } = await seeded();
        const before = await t.run(async (ctx) => ({ runs: await ctx.db.query("runs").collect(), site: await ctx.db.get("sites", siteId) }));

        await t.mutation(manualChecks.record, { criterion: "2.1.2", result: "fail", siteId });
        await t.mutation(manualChecks.record, { criterion: "3.3.8", result: "fail", siteId });

        const after = await t.run(async (ctx) => ({ runs: await ctx.db.query("runs").collect(), site: await ctx.db.get("sites", siteId) }));

        expect(after.runs).toStrictEqual(before.runs);
        expect(after.runs[0]?.counts).toStrictEqual({ high: 1, low: 0, medium: 0 });
        expect(after.site).toStrictEqual(before.site);
        expect(await t.query(manualChecks.list, { siteId })).toMatchObject({ entries: [{ result: "fail" }, { result: "fail" }] });
    });
});

describe("another organisation's data on the same shard", () => {
    /** A site of `org_2` and a result row of `org_2` for a site of `org_1`, on the shard of `org_1`: rows the checks of the organisation must never use. */
    const foreign = async (t: NonNullable<typeof current>, siteId: Awaited<ReturnType<typeof seeded>>["siteId"]) =>
        t.run(async (ctx) => {
            const other = await ctx.db.insert("sites", {
                address: "https://fremd.example.de",
                cadence: "weekly",
                createdAt: 1,
                createdBy: "u9",
                host: "fremd.example.de",
                language: "de",
                minAlertSeverity: "low",
                name: "Fremd",
                organizationId: "org_2",
                paused: false,
                recipients: [],
                verification: { state: "verified", token: "t" },
            });

            await ctx.db.insert("manual_checks", { criterion: "2.1.2", organizationId: "org_2", result: "fail", siteId, testedAt: 1, testerId: "u9" });
            await ctx.db.insert("manual_checks", { criterion: "2.4.3", note: "geheim", organizationId: "org_2", result: "pass", siteId: other, testedAt: 1, testerId: "u9" });

            return other;
        });

    it("refuses a site of another organisation, to read and to record", async () => {
        const { siteId, t } = await seeded();
        const other = await foreign(t, siteId);

        await expect(t.query(manualChecks.list, { siteId: other })).rejects.toMatchObject({ code: "NOT_FOUND" });
        await expect(t.mutation(manualChecks.record, { criterion: "1.3.2", result: "pass", siteId: other })).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("leaves out the rows of another organisation for a site of its own", async () => {
        const { siteId, t } = await seeded();

        await foreign(t, siteId);
        await t.mutation(manualChecks.record, { criterion: "2.4.3", result: "pass", siteId });

        expect((await t.query(manualChecks.list, { siteId })).entries.map((entry) => entry.criterion)).toStrictEqual(["2.4.3"]);
    });

    it("erases only the rows of the organisation that is named when a site is removed", async () => {
        const { siteId, t } = await seeded();
        const other = await foreign(t, siteId);

        await t.run((ctx) => ctx.runMutation(runs.eraseSiteRuns, { organizationId: ORG, siteId }));
        await t.run((ctx) => ctx.runMutation(runs.eraseSiteRuns, { organizationId: ORG, siteId: other }));

        // Both calls name org_1: the rows of org_2 stay, whichever site they belong to.
        expect((await rows(t)).map((row) => [row.organizationId, row.criterion]).toSorted((x, y) => String(x[1]).localeCompare(String(y[1])))).toStrictEqual([
            ["org_2", "2.1.2"],
            ["org_2", "2.4.3"],
        ]);
    });
});

describe("due again", () => {
    it("shows a result as due twelve months after it was recorded, not before", async () => {
        const { siteId, t } = await seeded();

        await t.mutation(manualChecks.record, { criterion: "1.3.2", result: "pass", siteId });

        vi.setSystemTime(new Date("2027-11-30T10:00:00Z"));
        expect((await t.query(manualChecks.list, { siteId })).entries[0]?.due).toBe(false);

        vi.setSystemTime(new Date("2027-12-01T10:00:00Z"));
        expect((await t.query(manualChecks.list, { siteId })).entries[0]?.due).toBe(true);
    });

    it("counts months in the calendar, and keeps a due failure in the list", () => {
        const recorded = Date.parse("2026-02-28T12:00:00Z");

        expect(new Date(dueAt(recorded)).toISOString()).toBe("2027-02-28T12:00:00.000Z");
        expect(isDue(recorded, recorded + 364 * DAY)).toBe(false);
        expect(isDue(recorded, recorded + 366 * DAY)).toBe(true);

        const summary = summarize(
            [
                { criterion: "2.1.2", result: "fail", testedAt: recorded },
                { criterion: "1.3.2", result: "pass", testedAt: recorded + 300 * DAY },
                { criterion: "1.1.1", result: "fail", testedAt: recorded },
            ],
            recorded + 400 * DAY,
        );

        // 1.1.1 has an automated rule: a row for it is ignored. The failed one is due but still listed.
        expect(summary).toMatchObject({ due: 1, lastTestedAt: recorded + 300 * DAY, tested: 2, total: MANUAL_CRITERIA.length });
        expect(summary.failed.map((entry) => [entry.criterion.id, entry.due])).toStrictEqual([["2.1.2", true]]);
    });
});

describe("a person who leaves, and erasure", () => {
    it("clears the tester of a member and keeps the results, on the organisation's shard only", async () => {
        const { siteId, t } = await seeded();

        await t.withIdentity(member).mutation(manualChecks.record, { criterion: "2.1.2", result: "pass", siteId });
        await t.mutation(manualChecks.record, { criterion: "2.4.3", result: "pass", siteId });
        await expect(t.run((ctx) => ctx.runMutation(manualChecks.clearTester, { organizationId: ORG, userId: "u2" }))).resolves.toStrictEqual({ cleared: 1 });

        // The order of a collect is not part of the contract.
        expect((await rows(t)).map((row) => [row.criterion, row.testerId]).toSorted((x, y) => String(x[0]).localeCompare(String(y[0])))).toStrictEqual([
            ["2.1.2", null],
            ["2.4.3", "u1"],
        ]);

        const other = harness("org_2");

        try {
            await expect(other.run((ctx) => ctx.runMutation(manualChecks.clearTester, { organizationId: ORG, userId: "u2" }))).rejects.toMatchObject({ code: "FORBIDDEN" });
        } finally {
            other.close();
        }
    });

    it("removes the results with the organisation, more than one batch of them", async () => {
        const { siteId, t } = await seeded();

        await t.run(async (ctx) => {
            for (let index = 0; index < 120; index += 1) {
                await ctx.db.insert("manual_checks", { criterion: `x.${index}`, organizationId: ORG, result: "pass", siteId, testedAt: 1, testerId: "u1" });
            }
        });

        // One call takes a batch of 100 and schedules itself again for the rest.
        await t.run((ctx) => ctx.runMutation(privacy.eraseOrganization, { organizationId: ORG }));
        await t.scheduler.advance(1000);
        await t.scheduler.advance(1000);

        expect(await rows(t)).toHaveLength(0);
    });

    it("removes the results with the site", async () => {
        const { siteId, t } = await seeded();

        await t.mutation(manualChecks.record, { criterion: "2.1.2", result: "pass", siteId });
        await t.mutation(sites.remove, { siteId });
        await t.scheduler.advance(1000);

        expect(await rows(t)).toHaveLength(0);
    });
});
