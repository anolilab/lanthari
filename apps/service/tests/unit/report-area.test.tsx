import { readFileSync } from "node:fs";

import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ReportView } from "../../src/components/report/report-view";
import { readReport } from "../../lunora/lib/report";
import { CH_ACCESSIBILITY_NOTE, CH_CONSENT_NOTE } from "../../../../src/lib/site-check/rules/notes";
import { report } from "../support/report";

/**
 * The legal area in a stored report. A report of a German site, and every report stored before the area was written into it, is shown exactly
 * as it was: the markup is compared with the page the earlier code rendered (`__snapshots__/report-area-*.html`).
 */

const i18n = setupI18n({ locale: "de", messages: { de: {} } });

const LAW_ELSEWHERE = "Diese Prüfung beruht auf Recht, das für den Rechtsraum Österreich nicht gilt oder dort anders geregelt ist. Deshalb wurde die Prüfung nicht ausgeführt. Der Rechtsraum ist die Angabe des Betreibers für diese Website.";

const lawElsewhere = (ruleId: string, title: string) => {
    return { group: "legal-pages", id: `NT-${ruleId}`, reason: LAW_ELSEWHERE, reasonCode: "law-elsewhere", ruleId, state: "not-applicable", title };
};

/** The report of a run as the engine stored it, with `extra` on top of it. */
const stored = (extra: Record<string, unknown> = {}): Record<string, unknown> => {
    const base = report({ findings: [{ observation: "Ein Fehler.", ruleId: "seo-title", severity: "high" }], notApplicable: 2, notTested: 1 });

    return { ...base, ...extra };
};

const page = (json: Record<string, unknown>): string => {
    const view = readReport(JSON.stringify(json));

    if (view === undefined) {
        throw new Error("the fixture report must parse");
    }

    return renderToStaticMarkup(createElement(I18nProvider, { i18n }, createElement(ReportView, { heading: "h1", report: view, siteName: "example.test" })));
};

describe("a report stored without a legal area", () => {
    it("is shown as the earlier code showed it (German site)", async () => {
        await expect(page(stored())).toMatchFileSnapshot("./__snapshots__/report-area-german.html");
    });

    it("is shown as the earlier code showed it, though its not-applicable rows name a legal area (a run of an Austrian site stored before the area was written into the report)", async () => {
        const base = stored();
        const notTested = [...(base["notTested"] as unknown[]), lawElsewhere("legal-imprint-link-not-found", "Impressum nicht gefunden"), lawElsewhere("legal-imprint-address-missing", "Anschrift fehlt im Impressum")];

        await expect(page({ ...base, notTested })).toMatchFileSnapshot("./__snapshots__/report-area-stored-before.html");
    });
});

describe("a report made for another country", () => {
    const austrian = (extra: Record<string, unknown> = {}): Record<string, unknown> => {
        const base = stored();
        const notTested = [...(base["notTested"] as unknown[]), lawElsewhere("legal-imprint-link-not-found", "Impressum nicht gefunden"), lawElsewhere("legal-imprint-address-missing", "Anschrift fehlt im Impressum")];

        return { ...base, legalArea: "at", notTested, ...extra };
    };

    it("names the legal area at the top, and the rules left out for it, by title and with the reason once", () => {
        const html = page(austrian());

        expect(html).toContain("Rechtsraum: Österreich");
        expect(html).toContain("Trifft im Rechtsraum Österreich nicht zu");
        expect(html).toContain("Impressum nicht gefunden");
        expect(html).toContain("Anschrift fehlt im Impressum");
        // The engine's own wording of the reason, as stored, once and not once per rule.
        expect(html.split("Diese Prüfung beruht auf Recht, das für den Rechtsraum Österreich nicht gilt").length - 1).toBe(1);
        expect(html.indexOf("Rechtsraum: Österreich")).toBeLessThan(html.indexOf("Trifft im Rechtsraum Österreich nicht zu"));
    });

    it("counts them in their own list and not as shop-like checks that do not apply", () => {
        const html = page(austrian());

        // Two shop rules did not apply, whatever the area: the closing line says two, not four.
        expect(html).toContain("2 Prüfungen treffen auf diese Website nicht zu");
        expect(readReport(JSON.stringify(austrian()))?.notApplicable).toBe(2);
    });

    it("names Switzerland for a Swiss report", () => {
        const html = page(austrian({ legalArea: "ch" }));

        expect(html).toContain("Rechtsraum: Schweiz");
        expect(html).toContain("Trifft im Rechtsraum Schweiz nicht zu");
    });

    it("names the area and nothing else when no rule was left out", () => {
        const html = page({ ...stored(), legalArea: "at" });

        expect(html).toContain("Rechtsraum: Österreich");
        expect(html).not.toContain("left-out-h");
    });

    it("reads the area and the countries whose rules were on, and nothing it does not know", () => {
        expect(readReport(JSON.stringify(austrian({ areaRules: ["ch", "at", "fr"] })))).toMatchObject({ areaRules: ["at", "ch"], legalArea: "at" });
        expect(readReport(JSON.stringify(austrian({ areaRules: "at" })))?.areaRules).toEqual([]);
        // "de" and anything else is no stamp: such a report is read as a German one.
        for (const value of ["de", "fr", 1, null, ["at"]]) {
            const view = readReport(JSON.stringify(austrian({ areaRules: ["at"], legalArea: value })));

            expect(view?.legalArea).toBeUndefined();
            expect(view?.areaRules).toEqual([]);
            expect(view?.leftOut).toEqual([]);
        }
    });

    it("shows every rule once, however often the engine listed it", () => {
        const base = austrian();
        const view = readReport(JSON.stringify({ ...base, notTested: [...(base["notTested"] as unknown[]), lawElsewhere("legal-imprint-link-not-found", "Impressum nicht gefunden")] }));

        expect(view?.leftOut.map((entry) => entry.ruleId)).toEqual(["legal-imprint-link-not-found", "legal-imprint-address-missing"]);
    });
});

describe("the note on accessibility in a report of an Austrian site", () => {
    const NOTE = "Das BaFG nennt dafür keine technische Norm wie WCAG.";
    const withAccessibility = (extra: Record<string, unknown>): Record<string, unknown> => {
        const base = stored();
        const findings = (base["findings"] as { group: string }[]).map((finding) => ({ ...finding, group: "accessibility" }));

        return { ...base, findings, ...extra };
    };

    it("is shown when the Austrian rules were on and the report has accessibility results", () => {
        expect(page(withAccessibility({ areaRules: ["at"], legalArea: "at" }))).toContain(NOTE);
    });

    it.each([
        ["the Austrian rules were off", { legalArea: "at" }],
        ["the site is German", {}],
        ["only the Swiss rules were on", { areaRules: ["ch"], legalArea: "ch" }],
        ["a Swiss site was sent the Austrian rules", { areaRules: ["at"], legalArea: "ch" }],
    ])("is not shown when %s", (_name, extra) => {
        expect(page(withAccessibility(extra))).not.toContain(NOTE);
    });

    it("is not shown when the report has no accessibility results", () => {
        expect(page({ ...stored(), areaRules: ["at"], legalArea: "at" })).not.toContain(NOTE);
    });
});

describe("a report of a Swiss site whose Swiss rules were on", () => {
    const swiss = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
        ...stored(),
        areaRules: ["ch"],
        legalArea: "ch",
        ...extra,
    });
    const withGroups = (groups: string[]): Record<string, unknown> => {
        const base = swiss();
        const findings = (base["findings"] as Record<string, unknown>[]).map((entry) => ({ ...entry }));

        return { ...base, findings: [...findings, ...groups.map((group, index) => ({ ...findings[0], group, id: `G${String(index)}`, ruleId: `${group}-x` }))] };
    };

    it("shows the note on accessibility under the BehiG and the note on cookies, when the report has those groups, and nothing for the BFSG", () => {
        const html = page(withGroups(["accessibility", "consent"]));

        expect(html).toContain("Die Prüfungen zur Barrierefreiheit laufen als Beobachtungen ohne rechtliche Schwere. Art. 6 BehiG");
        expect(html).toContain("nicht eine vorgängige Zustimmung");
        expect(html).not.toContain("Wahrnehmbar, bedienbar");
    });

    it("shows neither note without a Swiss report with the Swiss rules on", () => {
        for (const extra of [{ areaRules: [] }, { legalArea: "at" }]) {
            const html = page({ ...withGroups(["accessibility", "consent"]), ...extra });

            expect(html).not.toContain("Art. 6 BehiG");
            expect(html).not.toContain("nicht eine vorgängige Zustimmung");
        }
    });

    it("says in the report that the owner's statement about the EU is why the GDPR rules ran, and only then", () => {
        expect(page(swiss({ euTarget: true }))).toContain("Der Betreiber hat angegeben, dass die Website Personen in der EU angeboten wird");
        expect(page(swiss())).not.toContain("Personen in der EU angeboten");
        expect(page(swiss({ euTarget: "yes" }))).not.toContain("Personen in der EU angeboten");
    });

    it("keeps the exact texts of the engine's notes, which this view copies", () => {
        const view = readFileSync(new URL("../../src/components/report/report-parts.tsx", import.meta.url), "utf8").replaceAll(/\s+/g, " ");

        expect(view).toContain(CH_ACCESSIBILITY_NOTE.de);
        expect(view).toContain(CH_CONSENT_NOTE.de);
    });
});
