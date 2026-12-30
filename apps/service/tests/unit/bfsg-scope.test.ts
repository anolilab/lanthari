import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as activity from "../../lunora/activity";
import { applyBfsgScope, DUTY_RULES, scopedSeverity, scopeOfReport, withoutScopeNote } from "../../lunora/lib/bfsg-scope";
import type { BfsgScope } from "../../lunora/lib/bfsg-scope";
import { PROBE_RULES, storedFindings } from "../../lunora/lib/findings";
import type { EngineReport } from "../../lunora/lib/findings";
import * as findings from "../../lunora/findings";
import { buildTools } from "../../lunora/mcp/tools";
import * as privacy from "../../lunora/privacy";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { report } from "../support/report";

/** The BFSG answer of a site: what it does to severity and wording, and that it is made in one place, so every reader agrees. */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const admin = { ...owner, orgRole: "admin", userId: "u4" };
const member = { ...owner, orgRole: "member", userId: "u2" };
const viewer = { ...owner, orgRole: "viewer", userId: "u3" };
const PAGE = "https://kunde.example.de/";

interface Raw {
    group?: string;
    observation: string;
    page?: string;
    ruleId: string;
    severity: string;
}

/** The engine's report with the given findings, in the accessibility group unless told otherwise. */
const engineReport = (list: Raw[], rulesVersion = 3): EngineReport => {
    const base = report({ findings: list, rulesVersion }) as unknown as EngineReport & { findings: Record<string, unknown>[] };

    return {
        ...base,
        findings: base.findings.map((entry, index) => ({ ...entry, group: list[index]?.group ?? "accessibility", ...(list[index]?.page === undefined ? {} : { page: list[index]?.page }), recommendation: "Das Element beschriften." })),
    } as unknown as EngineReport;
};

const VIOLATION: Raw = { observation: `Die Regel \`button-name\` meldet 2 Elemente auf \`${PAGE}\`.`, ruleId: "a11y-violation", severity: "high" };
const BEST_PRACTICE: Raw = { observation: `Die Regel \`region\` meldet 1 Element auf \`${PAGE}\`.`, ruleId: "a11y-best-practice", severity: "low" };

const severities = (value: EngineReport): string[] => value.findings.map((entry) => entry.severity);

describe("the mapping of one report", () => {
    it("leaves the report of a site that does not know as the very same object", () => {
        const input = engineReport([VIOLATION, BEST_PRACTICE]);

        expect(applyBfsgScope(input, "unknown", "de")).toBe(input);
    });

    it("keeps the severity where the BFSG applies and words the duty on measured failures only", () => {
        const input = engineReport([
            VIOLATION,
            { ...BEST_PRACTICE, ruleId: "a11y-needs-review" },
            { observation: "Tab `x`", ruleId: "a11y-focus-trap", severity: "high" },
            { observation: "Text `x`", ruleId: "a11y-text-spacing-clipped", severity: "medium" },
            { observation: "Seite `x`", ruleId: "a11y-info-page-missing", severity: "medium" },
        ]);
        const result = applyBfsgScope(input, "applies", "de");

        expect(severities(result)).toEqual(["high", "low", "high", "medium", "medium"]);
        expect(result.findings[0]?.["recommendation"]).toContain("Das Element beschriften. Der Betreiber hat angegeben, dass das BFSG für diese Website gilt");
        expect(result.findings[0]?.["recommendation"]).toContain("ist selbst zu klären");
        expect(result.findings[0]?.["recommendation"]).not.toContain("Pflicht");
        expect(result.findings[2]?.["recommendation"]).toContain("§ 3 Abs. 1 BFSG");
        // A result that needs a person to look, a heuristic and the information page (another duty) are left alone.
        for (const index of [1, 3, 4]) {
            expect(result.findings[index]).toBe(input.findings[index]);
        }

        expect(result.counts).toEqual(input.counts);
        expect(result.findings[0]).not.toHaveProperty("engineSeverity");
    });

    it.each([
        ["micro-enterprise", "§ 3 Abs. 1 BFSG gilt nach § 3 Abs. 3 BFSG nicht für ihn", "Kleinstunternehmen"],
        ["no-consumer-service", "§ 1 Abs. 3 BFSG", "Verbraucher"],
    ] as const)("lowers an accessibility finding by one level and calls the fix recommended (%s)", (scope, citation, word) => {
        const input = engineReport([VIOLATION, { observation: "Reflow `x`", ruleId: "a11y-reflow-horizontal-scroll", severity: "medium" }, BEST_PRACTICE]);
        const result = applyBfsgScope(input, scope, "de");

        expect(severities(result)).toEqual(["medium", "low", "low"]);
        expect(result.findings[0]).toMatchObject({ engineSeverity: "high" });
        expect(result.findings[1]).toMatchObject({ engineSeverity: "medium" });
        expect(result.findings[0]?.["recommendation"]).toContain("empfohlen");
        expect(result.findings[0]?.["recommendation"]).toContain("Der Schweregrad ist deshalb um eine Stufe niedriger");
        expect(result.findings[0]?.["recommendation"]).toContain(citation);
        expect(result.findings[0]?.["recommendation"]).toContain(word);
        expect(result.findings[0]?.["recommendation"]).toContain("Der Betreiber hat angegeben");
        expect(result.findings[0]?.["recommendation"]).toContain("keine Rechtsberatung");
        // The lowest level stays; best practice carries no duty wording.
        expect(result.findings[2]).toBe(input.findings[2]);
        // The totals of the report follow the findings.
        expect(result.counts).toMatchObject({ high: 0, low: 2, medium: 1, ok: input.counts.ok, total: input.counts.total });
        expect(scopeOfReport(result)).toBe(scope);
    });

    it.each(["micro-enterprise", "no-consumer-service"] as const)("says a finding was lowered only when it was: a low duty finding is called recommended and not lowered (%s)", (scope) => {
        const input = engineReport([
            { ...VIOLATION, severity: "low" },
            { observation: "Reihenfolge `x`", ruleId: "a11y-focus-order-jump", severity: "low" },
            // A micro-enterprise's information finding is worded another way (see the next test).
            ...(scope === "no-consumer-service" ? [{ observation: "Links `x`", ruleId: "a11y-info-page-links", severity: "low" }] : [{ observation: "Fokus `x`", ruleId: "a11y-focus-hidden-element", severity: "low" }]),
        ]);
        const result = applyBfsgScope(input, scope, "de");

        expect(severities(result)).toEqual(["low", "low", "low"]);
        expect(result.counts).toEqual(input.counts);

        for (const entry of result.findings) {
            expect(entry["recommendation"], String(entry.ruleId)).toContain("empfohlen");
            expect(entry["recommendation"], String(entry.ruleId)).not.toContain("Stufe niedriger");
            expect(entry, String(entry.ruleId)).not.toHaveProperty("engineSeverity");
        }
    });

    it("leaves a micro-enterprise's findings about the information page as they are and says § 3 Abs. 3 covers § 3 Abs. 1 only", () => {
        const input = engineReport([
            { observation: "Seite `x`", ruleId: "a11y-info-page-missing", severity: "medium" },
            { observation: "Behörde `x`", ruleId: "a11y-info-page-authority", severity: "medium" },
            { observation: "Axe `x`", ruleId: "a11y-info-page-axe", severity: "medium" },
        ]);
        const micro = applyBfsgScope(input, "micro-enterprise", "de");

        expect(severities(micro)).toEqual(["medium", "medium", "medium"]);
        expect(micro.counts).toEqual(input.counts);

        for (const entry of micro.findings) {
            const text = String(entry["recommendation"]);

            expect(text, String(entry.ruleId)).toContain("§ 3 Abs. 1 BFSG gilt nach § 3 Abs. 3 BFSG nicht für ihn");
            expect(text, String(entry.ruleId)).toContain("Informationen nach § 14 Abs. 1 Nr. 2 BFSG mit Anlage 3");
            expect(text, String(entry.ruleId)).toContain("ist selbst zu klären");
            expect(text, String(entry.ruleId)).not.toContain("empfohlen");
            expect(text, String(entry.ruleId)).not.toContain("Stufe niedriger");
            expect(entry, String(entry.ruleId)).not.toHaveProperty("engineSeverity");
        }

        // Without a consumer service there is no duty to publish it either: those findings are lowered like the rest.
        expect(severities(applyBfsgScope(input, "no-consumer-service", "de"))).toEqual(["low", "low", "low"]);
    });

    it("keeps the engine's wording of a finding the answer worded, and gives it back", () => {
        const input = engineReport([VIOLATION]);
        const result = applyBfsgScope(input, "applies", "de");
        const [worded] = result.findings;

        expect(worded?.["engineRecommendation"]).toBe("Das Element beschriften.");
        expect(worded?.["recommendation"]).not.toBe("Das Element beschriften.");

        const restored = withoutScopeNote(worded as never);

        expect(restored["recommendation"]).toBe("Das Element beschriften.");
        expect(restored).not.toHaveProperty("engineRecommendation");
        // One the answer did not word comes back as it is.
        expect(withoutScopeNote(input.findings[0] as never)).toBe(input.findings[0]);
        // One the engine sent no wording for loses the note altogether.
        const bare = applyBfsgScope({ ...input, findings: [{ ...input.findings[0], recommendation: undefined } as never] }, "applies", "de").findings[0];

        expect(withoutScopeNote(bare as never)).not.toHaveProperty("recommendation");
    });

    it("words the note in English for an English site", () => {
        const result = applyBfsgScope(engineReport([VIOLATION]), "micro-enterprise", "en");

        expect(result.findings[0]?.["recommendation"]).toContain("The operator stated that it is a micro-enterprise offering services: § 3 (1) BFSG does not apply to it under § 3 (3) BFSG.");
        expect(result.findings[0]?.["recommendation"]).toContain("recommended");
        expect(result.findings[0]?.["recommendation"]).toContain("one level lower");
    });

    it("sets only accessibility findings: another group keeps what the engine said", () => {
        const input = engineReport([{ group: "technical", observation: "Header `x`", ruleId: "technical-security-headers-missing", severity: "high" }, VIOLATION]);
        const result = applyBfsgScope(input, "micro-enterprise", "de");

        expect(severities(result)).toEqual(["high", "medium"]);
        expect(result.findings[0]).toBe(input.findings[0]);
        expect(result.counts).toMatchObject({ high: 1, medium: 1 });
    });

    it("names the duty only on rules that state one, and every probe is among them", () => {
        for (const rule of PROBE_RULES) {
            expect(DUTY_RULES.has(rule), rule).toBe(true);
        }

        for (const rule of [
            "a11y-best-practice",
            "a11y-needs-review",
            "a11y-needs-review-wcag22",
            "a11y-coverage",
            "a11y-closed-regions",
            "a11y-page-not-scanned",
            "a11y-probe-not-run",
            "a11y-info-page-barriers",
            "a11y-info-page-enforcement",
            "a11y-info-page-feedback",
            "a11y-overlay-widget",
        ]) {
            expect(DUTY_RULES.has(rule), rule).toBe(false);
        }

        // Anlage 3 Nr. 1 c) is part of the information duty; the other parts of a statement are a model, and an overlay is no duty at all.
        expect(DUTY_RULES.has("a11y-info-page-requirements")).toBe(true);

        const violation = { group: "accessibility", ruleId: "a11y-violation" };

        expect(scopedSeverity(violation, "high", "applies")).toBe("high");
        expect(scopedSeverity(violation, "high", "unknown")).toBe("high");
        expect(scopedSeverity(violation, "high", "micro-enterprise")).toBe("medium");
        expect(scopedSeverity({ group: "seo", ruleId: "seo-title" }, "high", "micro-enterprise")).toBe("high");
    });

    it("never changes a finding's key: not for an anchor the engine sent, not for one worked out from the observation", () => {
        const withAnchor = { ...VIOLATION, observation: `Regel \`image-alt\` auf \`${PAGE}\`.`, ruleId: "a11y-violation" };
        const input = engineReport([VIOLATION, withAnchor]);

        (input.findings[1] as Record<string, unknown>)["anchor"] = "a11y-violation|image-alt|page";

        const before = storedFindings(input).map((entry) => entry.key);

        for (const scope of ["applies", "micro-enterprise", "no-consumer-service"] as BfsgScope[]) {
            expect(storedFindings(applyBfsgScope(input, scope, "de")).map((entry) => entry.key), scope).toEqual(before);
        }

        expect(before[1]).toBe("a11y-violation|image-alt|page");
    });
});

/** An Austrian site's report carries the stamp the engine writes (`legalArea`), and its scope note names the BaFG, never the BFSG. */
describe("the scope note of a report of an Austrian site", () => {
    const austrian = (list: Raw[]): EngineReport => ({ ...engineReport(list), legalArea: "at" }) as EngineReport;
    const recommendationOf = (value: EngineReport): string => String(value.findings[0]?.["recommendation"]);

    it.each([
        ["applies", ["BaFG", "§ 2 Abs. 2 Z 6 BaFG", "wahrnehmbar, bedienbar, verständlich und robust", "keine technische Norm"]],
        ["micro-enterprise", ["BaFG", "§ 6 Abs. 1 BaFG", "§ 4 Abs. 3 BaFG"]],
        ["no-consumer-service", ["BaFG", "§ 2 Abs. 2 Z 6 BaFG"]],
    ] as const)("names the BaFG and not the BFSG when the answer is %s", (scope, expected) => {
        const note = recommendationOf(applyBfsgScope(austrian([VIOLATION]), scope, "de"));

        for (const part of expected) {
            expect(note, scope).toContain(part);
        }

        expect(note, scope).not.toContain("BFSG");
        expect(note, scope).not.toMatch(/verstößt|Verstoß|verletzt|rechtswidrig/);
    });

    it("says the same in English, and never that a failure of a criterion breaches the Act", () => {
        for (const scope of ["applies", "micro-enterprise", "no-consumer-service"] as BfsgScope[]) {
            const note = recommendationOf(applyBfsgScope(austrian([VIOLATION]), scope, "en"));

            expect(note, scope).toContain("BaFG");
            expect(note, scope).not.toContain("BFSG");
            expect(note, scope).not.toMatch(/breach|violat|non-?compliant/i);
        }

        expect(recommendationOf(applyBfsgScope(austrian([VIOLATION]), "applies", "en"))).toContain("names no technical standard");
    });

    it("lowers the severity and keeps the keys exactly as for a German site", () => {
        const german = applyBfsgScope(engineReport([VIOLATION, BEST_PRACTICE]), "micro-enterprise", "de");
        const at = applyBfsgScope(austrian([VIOLATION, BEST_PRACTICE]), "micro-enterprise", "de");

        expect(severities(at)).toEqual(severities(german));
        expect(storedFindings(at).map((entry) => entry.key)).toEqual(storedFindings(german).map((entry) => entry.key));
    });

    it("leaves the note of a German site, and of a report whose stamp is not Austria, as it was", () => {
        for (const stamp of [undefined, "de", "ch", 1]) {
            const input = { ...engineReport([VIOLATION]), ...(stamp === undefined ? {} : { legalArea: stamp }) } as EngineReport;
            const note = recommendationOf(applyBfsgScope(input, "applies", "de"));

            expect(note, String(stamp)).toContain("Der Betreiber hat angegeben, dass das BFSG für diese Website gilt.");
            expect(note, String(stamp)).toContain("§ 3 Abs. 1 BFSG");
            expect(note, String(stamp)).not.toContain("BaFG");
        }
    });
});

/** A network with one site that proves ownership and one engine that answers with whatever `engine.next` holds. */
const engine = { next: report() as unknown };
const tokens = new Map<string, string>();
const network = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));

    if (url.hostname === "engine.test") {
        return Response.json({ ms: 5, report: engine.next });
    }

    if (url.hostname === "cloudflare-dns.com") {
        return Response.json({ Status: 0 });
    }

    const token = tokens.get(url.hostname);

    return url.pathname === "/" && token
        ? new Response(`<html><head><meta name="lanthari-verify" content="${token}"></head></html>`, { headers: { "content-type": "text/html" } })
        : new Response("nope", { status: 404 });
}) as typeof fetch;

const harness = () =>
    lunoraTest(schema, {
        env: { APP_BASE_URL: "https://app.example", ENGINE_URL: "http://engine.test" },
        fetch: network,
        functions: {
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
        } as never,
        queues: ["alertQueue"],
        shardKey: ORG,
    }).withIdentity(owner);

type Harness = ReturnType<typeof harness>;
let current: Harness | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T10:00:00Z"));
    engine.next = report();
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

/** A verified site on the Agency plan (the shared page is part of it), its baseline run done (it found nothing), alerts on at `minAlertSeverity`. */
const site = async (t: Harness, options: { minAlertSeverity?: "high" | "low" | "medium"; scope?: BfsgScope } = {}) => {
    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

    const siteId = await t.mutation(sites.create, { address: "kunde.example.de", cadence: "weekly", language: "de", minAlertSeverity: options.minAlertSeverity ?? "high", recipients: ["a@example.de"] });

    tokens.set("kunde.example.de", (await t.query(sites.get, { siteId })).site.verification.token);
    await t.action(verification.check, { siteId });
    engine.next = engineReport([]);
    await settle(t);

    if (options.scope !== undefined) {
        await t.mutation(sites.update, { bfsgScope: options.scope, siteId });
    }

    return siteId;
};

const check = async (t: Harness, siteId: Awaited<ReturnType<typeof site>>, next: EngineReport) => {
    engine.next = next;
    vi.setSystemTime(Date.now() + 60_000);
    await t.mutation(runs.start, { siteId });
    await settle(t);

    return (await t.query(runs.list, { siteId }))[0] as NonNullable<Awaited<ReturnType<typeof runs.list>>[number]>;
};

/** The report a share link opens, as the pseudo user of that link reads it. */
const sharedReportOf = async (t: Harness, runId: unknown): Promise<EngineReport> => {
    const shared = await t.withIdentity({ activeOrganizationId: ORG, orgRole: "share", userId: `share:${String(runId)}` }).query(runs.sharedReport, {});

    return JSON.parse(shared?.report ?? "{}") as EngineReport;
};

/** The findings of the work order an agent reads (`get_fix_plan`), with the tool run against this shard's real functions. */
const workOrderOf = async (t: Harness, siteId: unknown): Promise<{ recommendation?: string; severity: string }[]> => {
    const queries: Record<string, (args: never) => Promise<unknown>> = {
        "findings:list": (args) => t.query(findings.list, args),
        "runs:get": (args) => t.query(runs.get, args),
        "runs:list": (args) => t.query(runs.list, args),
    };
    const ctx = { forShard: () => ({ runQuery: (ref: { __lunoraRef: string }, args: never) => queries[ref.__lunoraRef]?.(args) }) } as never;
    const tool = buildTools(ctx, { organizationId: ORG, role: "owner", scopes: new Set(["lanthari:read"]), userId: "u1" }).find((entry) => entry.definition.name === "get_fix_plan");
    const result = await tool?.handle({ siteId: String(siteId) });

    return (result?.structuredContent?.["findings"] ?? []) as { recommendation?: string; severity: string }[];
};

describe("every reader shows the same mapped severity", () => {
    it("the list, the report view, both exports, the list across websites and the alert agree for a site the BFSG does not apply to", async () => {
        const t = (current = harness());
        const siteId = await site(t, { minAlertSeverity: "high", scope: "no-consumer-service" });
        const run = await check(t, siteId, engineReport([VIOLATION]));

        // The run: findings, counts, the diff.
        expect(run.findings.map((entry) => entry.severity)).toEqual(["medium"]);
        expect(run.counts).toEqual({ high: 0, low: 0, medium: 1 });
        expect(run.diff?.new).toHaveLength(1);

        // The report view and its totals.
        const view = await t.query(runs.get, { runId: run._id });
        const viewed = JSON.parse(view.report ?? "{}") as EngineReport;

        expect(severities(viewed)).toEqual(["medium"]);
        expect(viewed.counts).toMatchObject({ high: 0, low: 0, medium: 1 });
        expect(viewed.findings[0]?.["recommendation"]).toContain("empfohlen");
        expect(viewed.findings[0]).toMatchObject({ engineSeverity: "high" });

        // The JSON export and the CSV export.
        const exported = JSON.parse((await t.query(runs.exportReport, { runId: run._id })).json) as EngineReport;

        expect(severities(exported)).toEqual(["medium"]);
        expect(exported.counts).toMatchObject({ high: 0, medium: 1 });
        expect((await t.query(runs.exportCsv, { runId: run._id })).csv).toContain(";accessibility;mittel;");

        // The list across websites, the shared page and the work order an agent reads.
        expect((await t.query(findings.across, {})).map((row) => row.severity)).toEqual(["medium"]);
        expect(severities(await sharedReportOf(t, run._id))).toEqual(["medium"]);
        expect((await sharedReportOf(t, run._id)).counts).toMatchObject({ high: 0, medium: 1 });
        expect((await workOrderOf(t, siteId)).map((item) => item.severity)).toEqual(["medium"]);
        expect((await workOrderOf(t, siteId))[0]?.recommendation).toContain("empfohlen");

        // The site's own summary, and the alert: the finding is new, but medium is below the site's minimum.
        expect((await t.query(sites.get, { siteId })).site.lastRun?.counts).toEqual({ high: 0, low: 0, medium: 1 });
        expect(t.queues.sent("alertQueue")).toHaveLength(0);
    });

    it("the same finding on a site that did not answer is high everywhere and raises the alert", async () => {
        const t = (current = harness());
        const siteId = await site(t, { minAlertSeverity: "high" });
        const run = await check(t, siteId, engineReport([VIOLATION]));
        const viewed = JSON.parse((await t.query(runs.get, { runId: run._id })).report ?? "{}") as EngineReport;

        expect(run.findings.map((entry) => entry.severity)).toEqual(["high"]);
        expect(severities(viewed)).toEqual(["high"]);
        expect(viewed.findings[0]).not.toHaveProperty("engineSeverity");
        expect((await t.query(runs.exportCsv, { runId: run._id })).csv).toContain(";accessibility;hoch;");
        expect((await t.query(findings.across, {})).map((row) => row.severity)).toEqual(["high"]);
        expect(severities(await sharedReportOf(t, run._id))).toEqual(["high"]);
        expect((await workOrderOf(t, siteId)).map((item) => item.severity)).toEqual(["high"]);
        expect(t.queues.sent("alertQueue")).toHaveLength(1);
        // Stored as the engine sent it: not parsed and written again.
        expect((await t.query(runs.get, { runId: run._id })).report).toBe(JSON.stringify(engine.next));
    });

    it("an alert is raised where the BFSG applies, with the duty in the stored wording", async () => {
        const t = (current = harness());
        const siteId = await site(t, { minAlertSeverity: "high", scope: "applies" });
        const run = await check(t, siteId, engineReport([VIOLATION]));
        const viewed = JSON.parse((await t.query(runs.get, { runId: run._id })).report ?? "{}") as EngineReport;

        expect(run.findings.map((entry) => entry.severity)).toEqual(["high"]);
        expect(viewed.findings[0]?.["recommendation"]).toContain("ist selbst zu klären");
        expect(t.queues.sent("alertQueue")).toHaveLength(1);
    });
});

describe("a change of the setting", () => {
    it("makes no finding new and none fixed, and takes effect with the next check", async () => {
        const t = (current = harness());
        const siteId = await site(t, { minAlertSeverity: "low" });
        const first = await check(t, siteId, engineReport([VIOLATION, BEST_PRACTICE]));

        expect(first.counts).toEqual({ high: 1, low: 1, medium: 0 });

        await t.mutation(sites.update, { bfsgScope: "micro-enterprise", siteId });

        // The check made before the change is as it was.
        expect((await t.query(runs.list, { siteId }))[0]?.counts).toEqual({ high: 1, low: 1, medium: 0 });

        const second = await check(t, siteId, engineReport([VIOLATION, BEST_PRACTICE]));

        expect(second.counts).toEqual({ high: 0, low: 1, medium: 1 });
        expect(second.diff).toMatchObject({ fixed: [], rulesChanged: false, unchanged: 2 });
        expect(second.diff?.new).toEqual([]);
        // The same keys, so a decision about a finding stays with it.
        expect(second.findings.map((entry) => entry.key)).toEqual(first.findings.map((entry) => entry.key));

        await t.mutation(sites.update, { bfsgScope: "unknown", siteId });

        const third = await check(t, siteId, engineReport([VIOLATION, BEST_PRACTICE]));

        expect(third.counts).toEqual({ high: 1, low: 1, medium: 0 });
        expect(third.diff).toMatchObject({ fixed: [], unchanged: 2 });
        expect(third.diff?.new).toEqual([]);
    });

    it("a finding carried over from an earlier check keeps what that check made of it, in the run and in the report", async () => {
        const t = (current = harness());
        const siteId = await site(t, { minAlertSeverity: "low" });
        const first = await check(t, siteId, engineReport([{ ...VIOLATION, page: PAGE }]));

        expect(first.findings.map((entry) => entry.severity)).toEqual(["high"]);

        await t.mutation(sites.update, { bfsgScope: "micro-enterprise", siteId });

        // The next check read no page, so it cannot settle a finding about one: it is carried, not fixed and not new.
        const second = await check(t, siteId, engineReport([]));

        expect(second.diff).toMatchObject({ carried: 1, fixed: [], unchanged: 1 });
        expect(second.diff?.new).toEqual([]);
        expect(second.findings.map((entry) => [entry.key, entry.severity])).toEqual(first.findings.map((entry) => [entry.key, entry.severity]));

        const carried = JSON.parse((await t.query(runs.get, { runId: second._id, withCarried: true })).report ?? "{}") as EngineReport;

        expect(severities(carried)).toEqual(["high"]);
        expect(carried.counts).toMatchObject({ high: 1 });
    });
});

describe("a carried finding and the note of an answer that has changed", () => {
    const WORDED = "Das Element beschriften.";
    const noteOf = (value: EngineReport): unknown => value.findings[0]?.["recommendation"];

    it("shows no note that states an answer the site no longer gives, anywhere the carried finding is read", async () => {
        const t = (current = harness());
        const siteId = await site(t, { minAlertSeverity: "low", scope: "applies" });
        const first = await check(t, siteId, engineReport([{ ...VIOLATION, page: PAGE }]));

        expect(noteOf(JSON.parse((await t.query(runs.get, { runId: first._id })).report ?? "{}"))).toContain("Der Betreiber hat angegeben, dass das BFSG für diese Website gilt");

        await t.mutation(sites.update, { bfsgScope: "micro-enterprise", siteId });

        // The next check read no page: the finding is carried with its severity, and without the note of the old answer.
        const second = await check(t, siteId, engineReport([]));
        const carried = JSON.parse((await t.query(runs.get, { runId: second._id, withCarried: true })).report ?? "{}") as EngineReport;
        const exported = JSON.parse((await t.query(runs.exportReport, { runId: second._id })).json) as EngineReport;
        const shared = await sharedReportOf(t, second._id);

        for (const view of [carried, exported, shared]) {
            expect(severities(view)).toEqual(["high"]);
            expect(noteOf(view)).toBe(WORDED);
            expect(view.findings[0]).not.toHaveProperty("engineRecommendation");
        }

        expect((await workOrderOf(t, siteId))[0]).toMatchObject({ recommendation: WORDED, severity: "high" });
    });

    it("keeps the note of a carried finding while the answer is the one it was made under", async () => {
        const t = (current = harness());
        const siteId = await site(t, { minAlertSeverity: "low", scope: "applies" });

        await check(t, siteId, engineReport([{ ...VIOLATION, page: PAGE }]));

        const second = await check(t, siteId, engineReport([]));
        const carried = JSON.parse((await t.query(runs.get, { runId: second._id, withCarried: true })).report ?? "{}") as EngineReport;

        expect(noteOf(carried)).toContain("Der Betreiber hat angegeben, dass das BFSG für diese Website gilt");
        expect(await sharedReportOf(t, second._id).then(noteOf)).toContain("Der Betreiber hat angegeben");
    });
});

describe("who may change it, and what the feed says", () => {
    it("owners and admins may, members and viewers may not", async () => {
        const t = (current = harness());
        const siteId = await site(t);

        await t.withIdentity(admin).mutation(sites.update, { bfsgScope: "micro-enterprise", siteId });
        expect((await t.query(sites.get, { siteId })).site.bfsgScope).toBe("micro-enterprise");

        await t.withIdentity(owner).mutation(sites.update, { bfsgScope: "applies", siteId });
        expect((await t.query(sites.get, { siteId })).site.bfsgScope).toBe("applies");

        for (const identity of [member, viewer]) {
            await expect(t.withIdentity(identity).mutation(sites.update, { bfsgScope: "no-consumer-service", siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
        }

        expect((await t.query(sites.get, { siteId })).site.bfsgScope).toBe("applies");
    });

    it("records each change with the answer before and after, and only a change", async () => {
        const t = (current = harness());
        const siteId = await site(t);

        await t.mutation(sites.update, { bfsgScope: "micro-enterprise", name: "Kunde", siteId });
        // The form sends every field on every save: the same answer again is no entry.
        await t.mutation(sites.update, { bfsgScope: "micro-enterprise", name: "Kunde 2", siteId });
        await t.mutation(sites.update, { bfsgScope: "applies", siteId });

        const feed = (await t.query(activity.forSite, { siteId })).filter((entry) => entry.action === "site.bfsg_scope_changed");

        // The clock is faked, so the two entries share a time: compare them without an order.
        expect(feed.map((entry) => `${String(entry.meta["from"])} → ${String(entry.meta["to"])}`).toSorted()).toEqual(["micro-enterprise → applies", "unknown → micro-enterprise"]);
        expect(feed.every((entry) => entry.actorId === "u1")).toBe(true);

        // The answer is not also written into the general "settings changed" entry, and a save that changed only the answer adds none: two saves touched the name.
        const updated = (await t.query(activity.forSite, { siteId })).filter((entry) => entry.action === "site.updated").map((entry) => entry.meta["fields"]);

        expect(updated).toEqual([["name"], ["name"]]);
    });

    it("is open to every role that reads the feed", async () => {
        const t = (current = harness());
        const siteId = await site(t);

        await t.mutation(sites.update, { bfsgScope: "applies", siteId });

        expect((await t.withIdentity(viewer).query(activity.forSite, { siteId })).some((entry) => entry.action === "site.bfsg_scope_changed")).toBe(true);
    });
});

describe("erasure", () => {
    it("removing the site deletes its row and the answer with it; the feed entry of the change stays, like the other site entries", async () => {
        const t = (current = harness());
        const siteId = await site(t, { scope: "micro-enterprise" });

        await t.mutation(sites.remove, { siteId });
        await settle(t);

        expect(await t.run((ctx) => ctx.db.query("sites").collect())).toHaveLength(0);
        expect((await t.run((ctx) => ctx.db.query("saas_activity").collect())).filter((row) => row.action === "site.bfsg_scope_changed")).toHaveLength(1);
    });

    it("erasing the organisation leaves no table that holds an answer or its feed entry", async () => {
        const t = (current = harness());
        const siteId = await site(t, { scope: "no-consumer-service" });

        expect((await t.query(sites.get, { siteId })).site.bfsgScope).toBe("no-consumer-service");
        expect(await t.run((ctx) => ctx.runMutation(privacy.eraseOrganization, { organizationId: ORG }))).toMatchObject({ more: false });

        for (const table of privacy.ERASED_TABLES) {
            expect(JSON.stringify(await t.run((ctx) => ctx.db.query(table).collect())), table).not.toMatch(/micro-enterprise|no-consumer-service/);
        }
    });
});

/** A Swiss report whose Swiss rules were on is not weighed by the BFSG answer at all: BehiG Art. 6 names no exemption and no standard. */
describe("the scope answer on a report of a Swiss site with the Swiss rules on", () => {
    const swiss = (list: Raw[], extra: Record<string, unknown>): EngineReport => ({ ...engineReport(list), ...extra }) as EngineReport;

    it.each(["applies", "micro-enterprise", "no-consumer-service"] as const)("changes no severity and adds no sentence when the answer is %s, so the report cannot name the BFSG", (scope) => {
        const input = swiss([VIOLATION, BEST_PRACTICE], { areaRules: ["ch"], legalArea: "ch" });
        const output = applyBfsgScope(input, scope, "de");

        expect(output).toBe(input);
        expect(JSON.stringify(output)).not.toContain("Der Betreiber hat angegeben");
    });

    it("carries no stamp of the answer, so a finding carried from an earlier report made under an answer loses that report's note", () => {
        const on = applyBfsgScope(swiss([VIOLATION], { areaRules: ["ch"], legalArea: "ch" }), "applies", "de");
        const off = applyBfsgScope(swiss([VIOLATION], { legalArea: "ch" }), "applies", "de");

        expect(scopeOfReport(on as never)).toBe("unknown");
        expect(scopeOfReport(off as never)).toBe("applies");
        // The reader that carries a finding takes the note off when the two reports were made under different answers (`lib/carried.ts`).
        const carried = withoutScopeNote(off.findings[0] as never);

        expect(String(carried["recommendation"])).not.toContain("Der Betreiber hat angegeben");
    });

    it("still weighs the report of a Swiss site whose Swiss rules were off, as before", () => {
        for (const extra of [{ legalArea: "ch" }, { areaRules: [], legalArea: "ch" }, { areaRules: ["at"], legalArea: "ch" }]) {
            const output = applyBfsgScope(swiss([VIOLATION], extra), "micro-enterprise", "de");

            expect(severities(output), JSON.stringify(extra)).toEqual(["medium"]);
            expect(String(output.findings[0]?.["recommendation"])).toContain("BFSG");
        }
    });
});
