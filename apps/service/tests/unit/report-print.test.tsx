import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ReportView } from "../../src/components/report/report-view";
import { readReport } from "../../lunora/lib/report";
import { report } from "../support/report";

/** The printout of a report: what a closed `<details>` hides, and the pictures, must be in the page when it is printed. */

const PAGE = "https://kunde.example.de/";
const IMAGE = { height: 120, id: "d".repeat(32), width: 300 };
const OBSERVATION = "Die Regel image-alt meldet ein Bild ohne Text.";
const CHANGE = "Gib dem Bild ein alt-Attribut.";
const EXAMPLE = '<img alt="Logo">';
const VERIFY = "Lies die Seite mit einem Screenreader.";
const base = report({ findings: [{ observation: OBSERVATION, ruleId: "a11y-violation-image-alt", severity: "high" }] });
const finding = {
    ...base.findings[0],
    fix: { change: CHANGE, examples: [{ code: EXAMPLE, language: "html" }], location: "Vorlage", requiresHumanReview: false, verify: VERIFY },
    locations: [{ image: IMAGE, page: PAGE, selector: "img.logo" }],
    locationsTotal: 1,
};

const i18n = setupI18n({ locale: "de", messages: { de: {} } });
const html = (): string => {
    const parsed = readReport(JSON.stringify({ ...base, findings: [finding] }));

    if (parsed === undefined) {
        throw new Error("not a report");
    }

    return renderToStaticMarkup(createElement(I18nProvider, { i18n }, createElement(ReportView, { report: parsed, shotUrl: (id: string) => `/shots/${id}`, siteName: "kunde.example.de" })));
};

/** The markup with every `<details>` element taken out: what a browser that does not print closed ones shows. */
const withoutDetails = (text: string): string => text.replaceAll(/<details\b[\s\S]*?<\/details>/g, "");

describe("the printout of a report", () => {
    it("loads the pictures of its own list at once: a lazy image in a hidden block may never load before the page is printed", () => {
        const [onScreen = "", printed = ""] = html().split("hidden gap-3 print:grid");
        const tag = printed.match(/<img[^>]*>/)?.[0] ?? "";

        expect(tag).toContain("/shots/");
        expect(tag).toContain('loading="eager"');
        // The one on screen stays inside the closed list and loads when it is opened.
        expect(onScreen.match(/<img[^>]*>/)?.[0]).toContain('loading="lazy"');
    });

    it("holds the technical details and the fix outside their closed `<details>`, for print only", () => {
        const rest = withoutDetails(html());

        for (const part of [OBSERVATION, CHANGE, VERIFY, "alt=&quot;Logo&quot;"]) {
            expect(rest).toContain(part);
        }

        expect(rest).toContain("hidden print:block");
    });
});
