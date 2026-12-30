import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it } from "vitest";

import * as findings from "../../lunora/findings";
import { applyAcross } from "../../lunora/lib/across";
import { BOM, cell, toCsv } from "../../lunora/lib/csv";
import { findingElementId } from "../../lunora/lib/finding-id";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import { report } from "../support/report";

/** CSV export of one run and of the list across websites: the file's format, the formula guard, the filters and the plan gate. */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const viewer = { ...owner, orgRole: "viewer", userId: "u3" };
const APP = "https://app.example";

describe("the file format", () => {
    it("starts with the byte order mark, separates with ; and ends every line with CRLF", () => {
        const csv = toCsv(["a", "b"], [["1", "2"]]);

        expect(csv.startsWith(BOM)).toBe(true);
        expect(csv).toBe(`${BOM}a;b\r\n1;2\r\n`);
    });

    it("takes another delimiter and still guards a formula that follows it", () => {
        expect(toCsv(["a", "b"], [["1", "=1+1"]], ",")).toBe(`${BOM}a,b\r\n1,'=1+1\r\n`);
        expect(toCsv(["a", "b"], [["x,y", "z"]], ",")).toBe(`${BOM}a,b\r\n"x,y",z\r\n`);
    });

    it("quotes a cell with the delimiter, a quote or a line break, and doubles the quotes", () => {
        expect(cell("a;b")).toBe('"a;b"');
        expect(cell('say "hi"')).toBe('"say ""hi"""');
        expect(cell("one\ntwo")).toBe('"one\ntwo"');
        expect(cell("plain, with a comma")).toBe('"plain, with a comma"');
        expect(cell(null)).toBe("");
        expect(cell(7)).toBe("7");
    });

    it("prefixes a cell a spreadsheet would run as a formula, before quoting", () => {
        for (const start of ["=", "+", "-", "@", "\t", "\r"]) {
            expect(cell(`${start}SUM(A1)`), start).toMatch(/^"?'/);
        }

        expect(cell("=HYPERLINK(\"http://x\";\"y\")")).toBe('"\'=HYPERLINK(""http://x"";""y"")"');
        expect(cell("=1+1")).toBe("'=1+1");
        expect(cell("safe = text")).toBe("safe = text");
        // Leading spaces do not hide a formula, and a comma does not let one start a second cell for a reader that splits on it.
        expect(cell("  =1+1")).toBe("'  =1+1");
        expect(cell("a,=1+1")).toBe('"a,\'=1+1"');
    });

    it("keeps a formula out of every part of a row for a reader that splits on a comma, a semicolon or a line", () => {
        const formula = /^[ ]*[=+\-@\t\r]/;
        const hostile = ["x,=1+1,y", "x; +cmd|' /C calc'!A0", "one\n=1+1\ntwo", "one\r\n@SUM(A1)", "a,  -2+3", "a,\t=1", "plain"];
        const file = toCsv(["a", "b"], [hostile, hostile.slice().reverse()]).slice(BOM.length);

        // A reader that ignores the quotes: split the whole file on commas, on semicolons and on line breaks.
        for (const splitter of [/,/, /;/, /\r\n|\r|\n/]) {
            for (const part of file.split(splitter)) {
                expect(part.replace(/^"/, ""), JSON.stringify(part)).not.toMatch(formula);
            }
        }

        expect(cell("x,=1+1,y")).toBe('"x,\'=1+1,y"');
        expect(cell("one\n=1+1")).toBe('"one\n\'=1+1"');
        expect(cell("not, a formula = 1")).toBe('"not, a formula = 1"');
    });
});

describe("the filters of the list across websites", () => {
    const row = (siteName: string, severity: "high" | "low" | "medium", status: "fixed" | "ignored" | "open", fresh = false, clientName: string | null = null) => ({ assigneeId: null, clientId: clientName === null ? null : `id-${clientName}`, clientName, fresh, severity, siteName, status });
    const rows = [row("B", "low", "open"), row("A", "high", "open"), row("C", "medium", "fixed", true), row("D", "high", "ignored", false, "Kunde 1")];

    it("shows open ones by default, new first, then by severity", () => {
        expect(applyAcross(rows, {}).map((entry) => entry.siteName)).toEqual(["A", "B"]);
        expect(applyAcross(rows, { status: "alle" }).map((entry) => entry.siteName)).toEqual(["C", "A", "D", "B"]);
    });

    it("filters by status, severity and client", () => {
        expect(applyAcross(rows, { status: "ignored" }).map((entry) => entry.siteName)).toEqual(["D"]);
        expect(applyAcross(rows, { severity: "high", status: "alle" }).map((entry) => entry.siteName)).toEqual(["A", "D"]);
        expect(applyAcross(rows, { client: "id-Kunde 1", status: "alle" }).map((entry) => entry.siteName)).toEqual(["D"]);
    });
});

const harness = () => lunoraTest(schema, { env: { APP_BASE_URL: APP }, shardKey: ORG }).withIdentity(owner);

let current: ReturnType<typeof harness> | undefined;

afterEach(() => {
    current?.close();
    current = undefined;
});

/** A site with one finished run: a normal finding, one whose title is a formula, and one on two pages, with a stored status for the first. */
const seeded = async (plan: string, language: "de" | "en" = "de") => {
    const t = (current = harness());

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan }));

    const base = report({
        findings: [
            { observation: "Header fehlen auf `https://kunde.example.de/`", ruleId: "technical-security-headers-missing", severity: "high" },
            { observation: "Kein Titel auf `https://kunde.example.de/b`", ruleId: "seo-title", severity: "low" },
        ],
    }) as unknown as { findings: Record<string, unknown>[] };

    Object.assign(base.findings[0] as object, { basis: [{ reference: "§ 5 DDG" }], title: "=HYPERLINK(\"http://evil.example\";\"x\")", urls: ["https://kunde.example.de/", "https://kunde.example.de/c"] });

    const ids = await t.run(async (ctx) => {
        const clientId = await ctx.db.insert("clients", { createdAt: 1, name: "Kunde 1", nameKey: "kunde 1", organizationId: ORG });
        const siteId = await ctx.db.insert("sites", {
            address: "https://kunde.example.de",
            cadence: "weekly",
            clientId,
            createdAt: 1,
            createdBy: "u1",
            host: "kunde.example.de",
            language,
            minAlertSeverity: "low",
            name: "Kunde",
            organizationId: ORG,
            paused: false,
            recipients: [],
            verification: { state: "verified", token: "t" },
        });
        const runId = await ctx.db.insert("runs", {
            findings: [
                { group: "technical", key: "technical-security-headers-missing|https://kunde.example.de/", ruleId: "technical-security-headers-missing", severity: "high", title: "x" },
                { group: "technical", key: "seo-title|https://kunde.example.de/b", ruleId: "seo-title", severity: "low", title: "y" },
            ],
            organizationId: ORG,
            siteId,
            siteVerified: true,
            startedAt: Date.UTC(2026, 10, 30),
            state: "complete",
            trigger: "manual",
        });

        await ctx.db.insert("run_reports", { createdAt: 1, json: JSON.stringify(base), organizationId: ORG, runId, siteId });
        await ctx.db.insert("finding_states", { actorId: "u1", anchor: "seo-title|https://kunde.example.de/b", createdAt: 1, organizationId: ORG, ruleId: "seo-title", siteId, status: "ignored", updatedAt: 1 });

        return { runId, siteId };
    });

    return { ...ids, t };
};

describe("exporting one run", () => {
    it("writes every finding with its page, rule, status and a link to it, in German by default", async () => {
        const { runId, siteId, t } = await seeded("pro");
        const { csv, filename } = await t.query(runs.exportCsv, { runId });
        const lines = csv.slice(1).split("\r\n");

        expect(csv.startsWith(BOM)).toBe(true);
        expect(filename).toBe("kunde.example.de-2026-11-30.csv");
        expect(lines[0]).toBe("Website;Kunde;Seite;Regel;Gruppe;Schweregrad;Status;Titel;Beobachtung;Empfehlung;Grundlage;Link zum Bericht");
        expect(lines[1]).toContain(`Kunde;Kunde 1;https://kunde.example.de/ | https://kunde.example.de/c;technical-security-headers-missing;technical;hoch;offen;`);
        expect(lines[1]).toContain(";§ 5 DDG;");
        expect(lines[1]).toContain(`${APP}/sites/${String(siteId)}/runs/${String(runId)}#${findingElementId("technical-security-headers-missing|https://kunde.example.de/")}`);
        expect(lines[2]).toContain(";niedrig;ignoriert;");
    });

    it("guards a title that is a formula, so a spreadsheet does not run it", async () => {
        const { runId, t } = await seeded("pro");
        const { csv } = await t.query(runs.exportCsv, { runId });

        expect(csv).toContain(`"'=HYPERLINK(""http://evil.example"";""x"")"`);
        expect(csv).not.toMatch(/;=HYPERLINK/);
    });

    it("follows the site's language for the header and the words", async () => {
        const { runId, t } = await seeded("pro", "en");
        const { csv } = await t.query(runs.exportCsv, { runId });

        expect(csv).toContain("Website;Client;Page;Rule;Group;Severity;Status;Title;");
        expect(csv).toContain(";high;open;");
        expect(csv).toContain(";low;ignored;");
    });

    it("is part of every plan, for roles that may export", async () => {
        for (const plan of ["free", "pro", "agency"]) {
            const { runId, t } = await seeded(plan);

            expect((await t.query(runs.exportCsv, { runId })).csv).toContain(";technical-security-headers-missing;");
            await expect(t.withIdentity(viewer).query(runs.exportCsv, { runId })).rejects.toMatchObject({ code: "FORBIDDEN" });
            t.close();
        }
    });
});

describe("exporting the list across websites", () => {
    it("honours the current filters: open ones by default, ignored ones when asked, none for another severity", async () => {
        const { t } = await seeded("pro");
        const rowsOf = async (args: Parameters<typeof findings.exportAcross>[0] extends never ? never : { locale: "de" | "en"; severity?: "high" | "low" | "medium"; status?: "alle" | "ignored" | "open" | "fixed" | "false-positive"; client?: string }) =>
            (await t.query(findings.exportAcross, args)).csv.slice(1).split("\r\n").filter(Boolean).slice(1);

        expect(await rowsOf({ locale: "de" })).toHaveLength(1);
        expect(await rowsOf({ locale: "de", status: "ignored" })).toHaveLength(1);
        expect(await rowsOf({ locale: "de", status: "alle" })).toHaveLength(2);
        expect(await rowsOf({ locale: "de", severity: "medium", status: "alle" })).toHaveLength(0);
        expect(await rowsOf({ client: "Anderer", locale: "de", status: "alle" })).toHaveLength(0);
        expect((await rowsOf({ locale: "en", status: "ignored" }))[0]).toContain(";low;ignored;");
    });

    it("is part of every plan too, for roles that may export", async () => {
        const { t } = await seeded("free");

        expect((await t.query(findings.exportAcross, { locale: "de" })).filename).toMatch(/\.csv$/);
        await expect(t.withIdentity(viewer).query(findings.exportAcross, { locale: "de" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
});

describe("findings carried over from an earlier check", () => {
    /** The seeded site, whose latest check also shows a finding about a page it did not read: its text is in the report of an earlier check. */
    const withCarried = async () => {
        const { runId, siteId, t } = await seeded("pro");

        await t.run(async (ctx) => {
            const earlier = await ctx.db.insert("runs", { findings: [], organizationId: ORG, siteId, siteVerified: true, startedAt: Date.UTC(2026, 10, 20), state: "complete", trigger: "manual" });
            const old = report({ findings: [{ observation: "Titel doppelt auf `https://kunde.example.de/alt`", ruleId: "seo-title-duplicate", severity: "medium" }] }) as unknown as { findings: Record<string, unknown>[] };

            Object.assign(old.findings[0] as object, { page: "https://kunde.example.de/alt", title: "Titel der alten Seite" });
            await ctx.db.insert("run_reports", { createdAt: 1, json: JSON.stringify(old), organizationId: ORG, runId: earlier, siteId });

            const latest = await ctx.db.get("runs", runId);

            await ctx.db.patch("runs", runId, {
                findings: [
                    ...(latest?.findings ?? []),
                    { group: "seo", key: "seo-title-duplicate|https://kunde.example.de/alt", lastSeenAt: 5, lastSeenRunId: earlier, page: "https://kunde.example.de/alt", ruleId: "seo-title-duplicate", severity: "medium", title: "Titel der alten Seite" },
                ],
            });
        });

        return { runId, t };
    };

    it("are in the file of one run, with the text of the check that saw them", async () => {
        const { runId, t } = await withCarried();
        const { csv } = await t.query(runs.exportCsv, { runId });

        expect(csv).toContain("Titel der alten Seite");
        expect(csv).toContain("https://kunde.example.de/alt");
    });

    it("are in the file across websites, as they are in the list", async () => {
        const { t } = await withCarried();
        const { csv } = await t.query(findings.exportAcross, { locale: "de", status: "alle" });

        expect(csv).toContain("Titel der alten Seite");
    });
});
