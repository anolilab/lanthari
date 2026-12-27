import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as activity from "../../lunora/activity";
import { anchorOf } from "../../lunora/lib/findings";
import { DRAFT_LABEL, toText } from "../../lunora/lib/statement-draft";
import * as manualChecks from "../../lunora/manual-checks";
import * as privacy from "../../lunora/privacy";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import * as statement from "../../lunora/statement";
import { report } from "../support/report";

/** The draft of the accessibility information: the states, who may, what is stored, and what the text is built from. */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const member = { ...owner, orgRole: "member", userId: "u2" };
const viewer = { ...owner, orgRole: "viewer", userId: "u3" };
const agent = { ...owner, mcpClient: "oauth:client", mcpScopes: "lanthari:read lanthari:write" };
const ANSWERS = { contact: "barrieren@kunde.example.de", date: "2026-12-04", description: "Online-Termine für eine Praxis.", serviceName: "Praxis Kunde" };

const finding = (title: string, item: string, ruleId = "a11y-violation") => ({ observation: `Die Regel \`${item}\` meldet 2 Elemente auf \`https://kunde.example.de/\`.`, ruleId, severity: "medium", title });

/** The engine's report with the accessibility findings the draft reads. */
const accessibilityReport = (findings: ReturnType<typeof finding>[], gaps: string[] = []) => {
    const base = report({ findings });
    const notTested = gaps.map((ruleId) => ({ group: "accessibility", id: ruleId, reason: "Die Seite wurde nicht gelesen.", ruleId, state: "not-tested", title: ruleId }));

    return { ...base, findings: base.findings.map((entry, index) => ({ ...entry, group: "accessibility", title: findings[index]?.title ?? entry.title })), notTested };
};

const harness = (shardKey = ORG, env: Record<string, string> = {}) =>
    lunoraTest(schema, { env, functions: { "privacy:eraseOrganization": privacy.eraseOrganization, "runs:eraseSiteRuns": runs.eraseSiteRuns }, shardKey }).withIdentity(owner);

let current: ReturnType<typeof harness> | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-05T10:00:00Z"));
});

afterEach(() => {
    current?.close();
    current = undefined;
    vi.useRealTimers();
});

const FIRST = finding("Schaltflächen ohne Namen (WCAG 4.1.2)", "button-name");
const SECOND = finding("Bilder ohne Alternativtext (WCAG 1.1.1)", "image-alt");

/** A site on `plan`; with `findings`, one finished run that reported them. */
const seeded = async (options: { env?: Record<string, string>; findings?: ReturnType<typeof finding>[]; gaps?: string[]; json?: string; legalArea?: "at" | "ch" | "de"; plan?: string } = {}) => {
    const t = (current = harness(ORG, options.env));

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: options.plan ?? "pro" }));

    const siteId = await t.run(async (ctx) => {
        const id = await ctx.db.insert("sites", {
            address: "https://kunde.example.de",
            cadence: "weekly",
            createdAt: 1,
            createdBy: "u1",
            host: "kunde.example.de",
            language: "de",
            ...(options.legalArea === undefined ? {} : { legalArea: options.legalArea }),
            minAlertSeverity: "low",
            name: "Kunde",
            organizationId: ORG,
            paused: false,
            recipients: [],
            verification: { state: "verified", token: "t" },
        });

        if (options.findings) {
            const runId = await ctx.db.insert("runs", { findings: [], organizationId: ORG, siteId: id, siteVerified: true, startedAt: 1, state: "partial", trigger: "manual" });

            await ctx.db.insert("run_reports", { createdAt: 1, json: options.json ?? JSON.stringify(accessibilityReport(options.findings, options.gaps)), organizationId: ORG, runId, siteId: id });
        }

        return id;
    });

    return { siteId, t };
};

const textOf = async (t: NonNullable<typeof current>, siteId: Awaited<ReturnType<typeof seeded>>["siteId"]): Promise<string> => {
    const result = await t.query(statement.get, { siteId });

    if (result.state !== "ready" || !result.draft) {
        throw new Error(`no draft: ${result.state}`);
    }

    return toText(result.draft);
};

describe("the states", () => {
    it("says so when the site has no finished check, and refuses to draft", async () => {
        const { siteId, t } = await seeded();

        await expect(t.query(statement.get, { siteId })).resolves.toStrictEqual({ state: "no-run" });
        await expect(t.mutation(statement.draft, { ...ANSWERS, siteId })).rejects.toMatchObject({ code: "UNPROCESSABLE" });
        expect(await t.run((ctx) => ctx.db.query("statement_answers").collect())).toHaveLength(0);
    });

    it("gets and drafts by the same condition: a check whose report cannot be read counts as no check", async () => {
        const { siteId, t } = await seeded({ findings: [FIRST], json: "not json" });

        await expect(t.query(statement.get, { siteId })).resolves.toStrictEqual({ state: "no-run" });
        await expect(t.mutation(statement.draft, { ...ANSWERS, siteId })).rejects.toMatchObject({ code: "UNPROCESSABLE" });
    });

    it("shows the form first, then the draft once there are answers", async () => {
        const { siteId, t } = await seeded({ findings: [FIRST] });

        await expect(t.query(statement.get, { siteId })).resolves.toMatchObject({ answers: null, draft: null, state: "ready" });
        await t.mutation(statement.draft, { ...ANSWERS, siteId });

        const result = await t.query(statement.get, { siteId });

        expect(result).toMatchObject({ answers: ANSWERS, state: "ready" });
        expect(result.state === "ready" && result.draft?.label).toBe(DRAFT_LABEL);
    });

    it("is for a site under German law only while the legal area is on: another area gets no draft, and the answers are not stored", async () => {
        for (const legalArea of ["at", "ch"] as const) {
            const { siteId, t } = await seeded({ env: { LEGAL_AREA_ENABLED: "1" }, findings: [FIRST], legalArea });

            await expect(t.query(statement.get, { siteId })).resolves.toStrictEqual({ state: "area" });
            await expect(t.mutation(statement.draft, { ...ANSWERS, siteId })).rejects.toMatchObject({ code: "UNPROCESSABLE" });
            expect(await t.run((ctx) => ctx.db.query("statement_answers").collect())).toHaveLength(0);
            t.close();
        }
    });

    it("still drafts for a German site with the legal area on, and for any site while it is off", async () => {
        const german = await seeded({ env: { LEGAL_AREA_ENABLED: "1" }, findings: [FIRST], legalArea: "de" });

        await expect(german.t.mutation(statement.draft, { ...ANSWERS, siteId: german.siteId })).resolves.toMatchObject({ runId: expect.any(String) });
        german.t.close();

        const off = await seeded({ findings: [FIRST], legalArea: "at" });

        await expect(off.t.mutation(statement.draft, { ...ANSWERS, siteId: off.siteId })).resolves.toMatchObject({ runId: expect.any(String) });
    });

    it("is part of the paid plans only", async () => {
        const { siteId, t } = await seeded({ findings: [FIRST], plan: "free" });

        await expect(t.query(statement.get, { siteId })).resolves.toStrictEqual({ state: "plan" });
        await expect(t.mutation(statement.draft, { ...ANSWERS, siteId })).rejects.toMatchObject({ code: "PLAN_LIMIT" });
    });

    it("lets a member draft, and refuses a viewer, an agent and another organisation", async () => {
        const { siteId, t } = await seeded({ findings: [FIRST] });

        await expect(t.withIdentity(member).mutation(statement.draft, { ...ANSWERS, siteId })).resolves.toMatchObject({ runId: expect.any(String) });
        await expect(t.withIdentity(viewer).query(statement.get, { siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.withIdentity(viewer).mutation(statement.draft, { ...ANSWERS, siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.withIdentity(agent).query(statement.get, { siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.withIdentity(agent).mutation(statement.draft, { ...ANSWERS, siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.withIdentity({ ...owner, activeOrganizationId: "org_2" }).query(statement.get, { siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("refuses a date that is not a day, and keeps the answers it has", async () => {
        const { siteId, t } = await seeded({ findings: [FIRST] });

        await t.mutation(statement.draft, { ...ANSWERS, siteId });
        await expect(t.mutation(statement.draft, { ...ANSWERS, date: "morgen", siteId })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        expect(await t.run((ctx) => ctx.db.query("statement_answers").collect())).toMatchObject([{ date: "2026-12-04" }]);
    });
});

describe("what the text is built from", () => {
    it("names the open accessibility findings, not the fixed, ignored or false positive ones", async () => {
        const { siteId, t } = await seeded({ findings: [FIRST, SECOND] });

        await t.mutation(statement.draft, { ...ANSWERS, siteId });
        expect(await textOf(t, siteId)).toContain("- Schaltflächen ohne Namen (WCAG 4.1.2)\n- Bilder ohne Alternativtext (WCAG 1.1.1)");

        const [first, second] = accessibilityReport([FIRST, SECOND]).findings.map((entry) => anchorOf(entry));

        await t.run(async (ctx) => {
            const base = { actorId: "u1", createdAt: 1, organizationId: ORG, ruleId: "a11y-violation", siteId, updatedAt: 1 };

            await ctx.db.insert("finding_states", { ...base, anchor: first as string, status: "ignored" });
            await ctx.db.insert("finding_states", { ...base, anchor: second as string, status: "false-positive" });
        });

        const text = await textOf(t, siteId);

        expect(text).not.toContain("Schaltflächen ohne Namen");
        expect(text).not.toContain("Bilder ohne Alternativtext");
        expect(text).toContain("Die bisherigen Prüfungen haben keine offenen Barrieren ergeben");
        expect(text).toContain("1 Beobachtung ist als ignoriert markiert");
    });

    it("does not call a check clean when it could not test pages, and keeps the standing limits out of that", async () => {
        const standing = await seeded({ findings: [], gaps: ["a11y-coverage", "a11y-closed-regions", "a11y-info-page-axe"] });

        await standing.t.mutation(statement.draft, { ...ANSWERS, siteId: standing.siteId });
        expect(await textOf(standing.t, standing.siteId)).toContain("Sie hat keine offenen Beobachtungen zur Barrierefreiheit gemeldet");
        standing.t.close();

        const gappy = await seeded({ findings: [], gaps: ["a11y-coverage", "a11y-page-not-scanned", "a11y-document-not-tested"] });

        await gappy.t.mutation(statement.draft, { ...ANSWERS, siteId: gappy.siteId });

        const text = await textOf(gappy.t, gappy.siteId);

        expect(text).not.toContain("Sie hat keine offenen Beobachtungen");
        expect(text).toContain("Nicht alle Prüfungen auf Barrierefreiheit konnten durchgeführt werden");
        expect(text).toContain("Verlinkte Dokumente, zum Beispiel PDF-Dateien, wurden nicht auf Barrierefreiheit geprüft.");
    });

    it("takes the manual results in: a current pass is named, a due one is not, a failure is a barrier", async () => {
        const { siteId, t } = await seeded({ findings: [] });

        await t.mutation(manualChecks.record, { criterion: "2.4.3", result: "pass", siteId });
        await t.mutation(manualChecks.record, { criterion: "2.1.2", result: "fail", siteId });
        await t.mutation(statement.draft, { ...ANSWERS, siteId });

        const fresh = await textOf(t, siteId);

        expect(fresh).toContain("- 2.4.3 Die Fokusreihenfolge ist sinnvoll");
        expect(fresh).toContain("2.1.2 Der Fokus bleibt nirgends hängen (von Hand geprüft)");

        vi.setSystemTime(new Date("2027-12-06T10:00:00Z"));

        const later = await textOf(t, siteId);

        expect(later).not.toContain("Von Hand geprüft, ohne Beanstandung");
        expect(later).toContain("2.1.2 Der Fokus bleibt nirgends hängen (von Hand geprüft)");
        expect(later).toContain("2 Ergebnisse sind älter als zwölf Monate");
    });

    it("keeps no finding text from a code span, and does not store the text", async () => {
        const { siteId, t } = await seeded({ findings: [finding("Link `a[href=\"/privat\"]` ohne Namen (WCAG 2.4.4)", "link-name")] });

        await t.mutation(statement.draft, { ...ANSWERS, siteId });

        const text = await textOf(t, siteId);

        expect(text).toContain("- Link ohne Namen (WCAG 2.4.4)");
        expect(text).not.toContain("privat");

        const stored = JSON.stringify(await t.run((ctx) => ctx.db.query("statement_answers").collect()));

        expect(stored).not.toContain("Marktüberwachungsbehörde");
        expect(stored).toContain("Praxis Kunde");
    });
});

describe("the site's BFSG answer", () => {
    it("is read as it stands now, not as it was at the check: the draft changes at once", async () => {
        const { siteId, t } = await seeded({ findings: [FIRST] });

        await t.mutation(statement.draft, { ...ANSWERS, siteId });
        expect(await textOf(t, siteId)).toContain("[Prüfe, ob die Pflicht für dich gilt: § 3 Abs. 3 BFSG");

        await t.mutation(sites.update, { bfsgScope: "micro-enterprise", siteId });

        const text = await textOf(t, siteId);

        expect(text).toContain("Der Betreiber hat angegeben, dass er ein Kleinstunternehmen ist, das Dienstleistungen anbietet, und dass § 3 Abs. 1 BFSG deshalb nach § 3 Abs. 3 BFSG nicht für ihn gilt");
        expect(text).toContain("[Nenne den Grund:");
        expect(text).not.toContain("[Prüfe, ob die Pflicht für dich gilt");

        await t.mutation(sites.update, { bfsgScope: "applies", siteId });
        expect(await textOf(t, siteId)).toContain("Der Betreiber hat angegeben, dass das BFSG für diese Website gilt (§ 1 Abs. 3 BFSG).");
    });
});

describe("the feed, and erasure", () => {
    it("writes statement.drafted with the run, never the answers", async () => {
        const { siteId, t } = await seeded({ findings: [FIRST] });
        const { runId } = await t.mutation(statement.draft, { ...ANSWERS, siteId });
        const entries = (await t.query(activity.forOrganization, {})).entries.filter((entry) => entry.action === "statement.drafted");

        expect(entries).toHaveLength(1);
        expect(entries[0]?.meta).toStrictEqual({ runId });
        expect(JSON.stringify(entries)).not.toContain("barrieren@");
    });

    it("removes the answers with the site", async () => {
        const { siteId, t } = await seeded({ findings: [FIRST] });

        await t.mutation(statement.draft, { ...ANSWERS, siteId });
        await t.mutation(sites.remove, { siteId });
        await t.scheduler.advance(1000);
        expect(await t.run((ctx) => ctx.db.query("statement_answers").collect())).toHaveLength(0);
    });

    it("removes the answers with the organisation", async () => {
        const { siteId, t } = await seeded({ findings: [FIRST] });

        await t.mutation(statement.draft, { ...ANSWERS, siteId });
        await t.run((ctx) => ctx.runMutation(privacy.eraseOrganization, { organizationId: ORG }));
        expect(await t.run((ctx) => ctx.db.query("statement_answers").collect())).toHaveLength(0);
    });
});

describe("every open accessibility finding", () => {
    const CONTRAST = finding("Text mit zu wenig Kontrast (WCAG 1.4.3)", "color-contrast", "a11y-needs-review");

    it("does not call a check clean while a result that needs a person is open, and does not name it a barrier", async () => {
        const { siteId, t } = await seeded({ findings: [CONTRAST] });

        await t.mutation(statement.draft, { ...ANSWERS, siteId });

        const text = await textOf(t, siteId);

        expect(text).toContain("1 Hinweis der automatischen Prüfung muss von Hand geprüft werden.");
        expect(text).not.toContain("keine offenen Beobachtungen");
        expect(text).not.toContain("keine offenen Barrieren");
        expect(text).not.toContain("Folgende Barrieren sind bekannt:");
        expect(text).not.toContain("Text mit zu wenig Kontrast");
    });

    it("counts a result that a person set aside as ignored, not as waiting", async () => {
        const { siteId, t } = await seeded({ findings: [CONTRAST] });
        const [anchor] = accessibilityReport([CONTRAST]).findings.map((entry) => anchorOf(entry));

        await t.run((ctx) => ctx.db.insert("finding_states", { actorId: "u1", anchor: anchor as string, createdAt: 1, organizationId: ORG, ruleId: "a11y-needs-review", siteId, status: "ignored", updatedAt: 1 }));
        await t.mutation(statement.draft, { ...ANSWERS, siteId });

        const text = await textOf(t, siteId);

        expect(text).not.toContain("von Hand geprüft werden.");
        expect(text).toContain("1 Beobachtung ist als ignoriert markiert");
    });

    it("leaves out what is said about the information page itself, which is what the draft is for", async () => {
        const { siteId, t } = await seeded({ findings: [finding("Keine Seite mit Informationen zur Barrierefreiheit", "x", "a11y-info-page-missing")] });

        await t.mutation(statement.draft, { ...ANSWERS, siteId });
        expect(await textOf(t, siteId)).toContain("Sie hat keine offenen Beobachtungen zur Barrierefreiheit gemeldet");
    });
});

describe("another organisation's data on the same shard", () => {
    const foreignSite = async (t: NonNullable<typeof current>) =>
        t.run((ctx) =>
            ctx.db.insert("sites", {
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
            }),
        );

    it("refuses a site of another organisation, to read and to draft", async () => {
        const { t } = await seeded({ findings: [FIRST] });
        const other = await foreignSite(t);

        await expect(t.query(statement.get, { siteId: other })).rejects.toMatchObject({ code: "NOT_FOUND" });
        await expect(t.mutation(statement.draft, { ...ANSWERS, siteId: other })).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("does not read a stored report of another organisation as the check of this site", async () => {
        const { siteId, t } = await seeded();

        await t.run(async (ctx) => {
            const runId = await ctx.db.insert("runs", { findings: [], organizationId: ORG, siteId, siteVerified: true, startedAt: 1, state: "partial", trigger: "manual" });

            await ctx.db.insert("run_reports", { createdAt: 1, json: JSON.stringify(accessibilityReport([FIRST])), organizationId: "org_2", runId, siteId });
        });

        await expect(t.query(statement.get, { siteId })).resolves.toStrictEqual({ state: "no-run" });
        await expect(t.mutation(statement.draft, { ...ANSWERS, siteId })).rejects.toMatchObject({ code: "UNPROCESSABLE" });
    });

    it("ignores the triage states and manual results of another organisation for a site of its own", async () => {
        const { siteId, t } = await seeded({ findings: [FIRST] });
        const [anchor] = accessibilityReport([FIRST]).findings.map((entry) => anchorOf(entry));

        await t.run(async (ctx) => {
            await ctx.db.insert("finding_states", { actorId: "u9", anchor: anchor as string, createdAt: 1, organizationId: "org_2", ruleId: "a11y-violation", siteId, status: "ignored", updatedAt: 1 });
            await ctx.db.insert("manual_checks", { criterion: "2.1.2", organizationId: "org_2", result: "fail", siteId, testedAt: Date.now(), testerId: "u9" });
        });
        await t.mutation(statement.draft, { ...ANSWERS, siteId });

        const text = await textOf(t, siteId);

        expect(text).toContain("- Schaltflächen ohne Namen (WCAG 4.1.2)");
        expect(text).not.toContain("2.1.2");
        expect(text).not.toContain("als ignoriert markiert");
    });

    it("erases only the answers of the organisation that is named", async () => {
        const { siteId, t } = await seeded({ findings: [FIRST] });

        await t.run((ctx) => ctx.db.insert("statement_answers", { contact: "x", date: "", description: "x", organizationId: "org_2", serviceName: "x", siteId, updatedAt: 1 }));
        await t.run((ctx) => ctx.runMutation(runs.eraseSiteRuns, { organizationId: ORG, siteId }));

        expect(await t.run((ctx) => ctx.db.query("statement_answers").collect())).toHaveLength(1);
    });
});
