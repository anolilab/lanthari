import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { readReport } from "../../lunora/lib/report";
import { ReportView } from "../../src/components/report/report-view";
import { report } from "../support/report";

/** The group on AI assistants is in the report when its rules found nothing to fix: what it looked at is shown, with the links to the groups that judge the rest. */

const i18n = setupI18n({ locale: "de", messages: { de: {} } });

const fineRow = { basis: [], group: "ai", id: "AI1", kind: "measured", needsLegalReview: false, observation: "Unter `https://example.test/llms.txt` liegt keine Datei llms.txt.", recommendation: "Nichts zu tun.", ruleId: "ai-llms-txt", severity: "ok", state: "ok", stepKey: "ai-readable", title: "Die Datei llms.txt" };

const page = (json: Record<string, unknown>): string => {
    const view = readReport(JSON.stringify(json));

    if (view === undefined) {
        throw new Error("the fixture report must parse");
    }

    return renderToStaticMarkup(createElement(I18nProvider, { i18n }, createElement(ReportView, { heading: "h1", report: view, siteName: "example.test", triage: () => createElement("button", undefined, "TRIAGE") })));
};

describe("the group on AI assistants in a report where nothing needs a fix", () => {
    it("has its section, its observation and the pointers to the other groups, and no triage on an observation that is fine", () => {
        const html = page({ ...report({ findings: [{ observation: "Ein Fehler.", ruleId: "seo-title", severity: "high" }] }), fine: [fineRow, { ...fineRow, group: "seo", ruleId: "seo-ai-crawlers", title: "Zugriff von KI-Crawlern" }] });

        expect(html).toContain('id="group-ai"');
        expect(html).toContain("Zugriff von KI-Crawlern");
        expect(html).toContain("Die Datei llms.txt");
        expect(html).toContain("In diesem Bericht hat sie keinen Befund.");
        expect(html).toContain("Gruppe „Barrierefreiheit“");
        expect(html.match(/TRIAGE/g)?.length).toBe(1);
    });

    it("shows no section of it, and no row, for a report that has no row of the group (the free check)", () => {
        const html = page({ ...report({ findings: [{ observation: "Ein Fehler.", ruleId: "seo-title", severity: "high" }] }), fine: [{ ...fineRow, group: "seo", ruleId: "seo-ai-crawlers", title: "Zugriff von KI-Crawlern" }] });

        expect(html).not.toContain('id="group-ai"');
        expect(html).not.toContain("Zugriff von KI-Crawlern");
    });

    it("counts the findings of the section and not its observations that are fine", () => {
        const found = { ...fineRow, observation: "Fehlerstatus.", ruleId: "ai-markdown-answer", severity: "low", state: "found" };
        const html = page({ ...report(), findings: [found], fine: [fineRow, { ...fineRow, ruleId: "ai-rights-signals" }] });

        expect(html).toMatch(/href="#group-ai"[^>]*>[^<]*<span[^>]*>1<\/span>/);
    });

    it("leaves out the observations of other groups that are fine", () => {
        const html = page({ ...report(), fine: [{ ...fineRow, group: "technical", ruleId: "technical-caa-ok", title: "CAA vorhanden" }] });

        expect(html).not.toContain("CAA vorhanden");
    });
});

describe("the files for agents in the section of the group", () => {
    const interfaces = {
        ...fineRow,
        id: "AI8",
        observation: "Die Prüfung hat keine Dateien für KI-Agenten gefunden. Das ist in Ordnung, es gibt nichts zu tun. Gesucht wird nach den Dateien.",
        ruleId: "ai-agent-interfaces",
        title: "Dateien für KI-Agenten",
    };
    const secret = {
        ...fineRow,
        observation: "In der Datei `https://example.test/.well-known/ucp` steht etwas, das wie ein Schlüssel oder Token aussieht: GitHub token.",
        ruleId: "ai-agent-file-secret",
        severity: "medium",
        state: "found",
        title: "Eine öffentliche Datei enthält einen Schlüssel",
    };

    it("shows the one row that says none found and nothing to do, in the section, with no triage on it", () => {
        const html = page({ ...report({ findings: [{ observation: "Ein Fehler.", ruleId: "seo-title", severity: "high" }] }), fine: [fineRow, interfaces] });

        expect(html).toContain("Dateien für KI-Agenten");
        expect(html).toContain("es gibt nichts zu tun");
        expect(html.match(/TRIAGE/g)?.length).toBe(1);
    });

    it("shows a key in a file as a finding of the section, naming the file and the kind and nothing of a value", () => {
        const html = page({ ...report(), findings: [secret], fine: [fineRow, interfaces] });

        expect(html).toContain("Eine öffentliche Datei enthält einen Schlüssel");
        expect(html).toContain("https://example.test/.well-known/ucp");
        expect(html).toContain("GitHub token");
        expect(html).toMatch(/href="#group-ai"[^>]*>[^<]*<span[^>]*>1<\/span>/);
    });

    it("counts the not applicable row that says no shop as no gap and shows no row for it", () => {
        const view = readReport(JSON.stringify({ ...report(), fine: [fineRow, interfaces], notTested: [{ group: "ai", id: "NT1", reason: "x", reasonCode: "shop-files-not-asked", ruleId: "ai-agent-interfaces", state: "not-applicable", title: "Dateien für KI-Agenten" }] }));

        expect(view?.notTested).toEqual([]);
        expect(view?.notApplicable).toBeGreaterThanOrEqual(1);
    });

    it("shows nothing of it for a report with no row of the group (the free check)", () => {
        const html = page({ ...report({ findings: [{ observation: "Ein Fehler.", ruleId: "seo-title", severity: "high" }] }), fine: [] });

        expect(html).not.toContain("Dateien für KI-Agenten");
        expect(html).not.toContain('id="group-ai"');
    });
});

describe("the visit under the names of AI crawlers in the section of the group", () => {
    const visit = {
        ...fineRow,
        id: "AI9",
        observation: "Am 23.12.2026 hat die Prüfung die Startseite zusätzlich unter dem Namen von KI-Crawlern abgerufen. Abgewiesen: OAI-SearchBot. Das ist eine Information und kein Mangel.",
        recommendation: "So lässt sich das herausfinden: Adresslisten: `https://openai.com/searchbot.json` und `https://www.perplexity.ai/perplexitybot.json`.",
        ruleId: "ai-crawler-visit",
        title: "Abruf unter dem Namen von KI-Crawlern",
    };

    it("shows the row with its date and the steps with both address lists, no triage on it, and no gap", () => {
        const html = page({ ...report({ findings: [{ observation: "Ein Fehler.", ruleId: "seo-title", severity: "high" }] }), fine: [fineRow, visit] });

        expect(html).toContain("Abruf unter dem Namen von KI-Crawlern");
        expect(html).toContain("Am 23.12.2026");
        expect(html).toContain("https://openai.com/searchbot.json");
        expect(html).toContain("https://www.perplexity.ai/perplexitybot.json");
        expect(html.match(/TRIAGE/g)?.length).toBe(1);
    });

    it("is still in the section when the group has many rows that are fine: the cap of the section cannot cut it", () => {
        const others = Array.from({ length: 12 }, (_, index) => ({ ...fineRow, id: `AI${String(20 + index)}`, ruleId: `ai-other-${String(index)}`, title: `Zeile ${String(index)}` }));
        const html = page({ ...report(), fine: [...others, visit] });

        expect(html).toContain("Abruf unter dem Namen von KI-Crawlern");
    });
});
