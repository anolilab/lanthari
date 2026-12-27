import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ReportView } from "../../src/components/report/report-view";
import { readReport, readSteps } from "../../lunora/lib/report";
import { report } from "../support/report";

const i18n = setupI18n({ locale: "de", messages: { de: {} } });

const page = (extra: Record<string, unknown>, options: { branding?: { logo?: string; name?: string } } = {}, notTested = 0): string => {
    const view = readReport(
        JSON.stringify({ ...report({ findings: [{ observation: "Ein Fehler.", ruleId: "seo-title", severity: "high" }], notTested }), ...extra }),
    );

    if (view === undefined) {
        throw new Error("the fixture report must parse");
    }

    return renderToStaticMarkup(
        createElement(
            I18nProvider,
            { i18n },
            createElement(ReportView, { branding: options.branding ?? null, heading: "h1", report: view, siteName: "example.test" }),
        ),
    );
};

describe("readSteps", () => {
    it("is empty for a report without an action list", () => {
        expect(readSteps(undefined)).toEqual([]);
        expect(readSteps("steps")).toEqual([]);
    });

    it("keeps the steps with the shape the engine writes and leaves the others out", () => {
        const steps = readSteps([
            { findingIds: ["F1"], key: "a", text: "Tun.", title: "Erstens" },
            { findingIds: "F1", key: "b", text: "Tun.", title: "Kaputt" },
            { key: "c", title: "Ohne Text" },
        ]);

        expect(steps).toEqual([{ findingIds: ["F1"], key: "a", text: "Tun.", title: "Erstens" }]);
    });
});

describe("the report board", () => {
    it("has one h1, the figures and a contents list, and no action list for a report without steps", () => {
        const html = page({});

        expect(html.match(/<h1/g)).toHaveLength(1);
        expect(html).toContain('href="#group-technical"');
        expect(html).not.toContain("Zuerst angehen");
    });

    it("lists a step with a link to the finding it names, and drops a step whose findings are not in the report", () => {
        const html = page({
            steps: [
                { findingIds: ["F1"], key: "a", text: "Zuerst dies.", title: "Erster Schritt" },
                { findingIds: ["X9"], key: "b", text: "Nirgends.", title: "Verwaister Schritt" },
            ],
        });

        expect(html).toContain("Erster Schritt");

        const target = /href="#(f-[^"]+)"/.exec(html)?.[1];

        expect(target).toBeDefined();
        expect(html).toContain(`id="${target}"`);
        expect(html).not.toContain("Verwaister Schritt");
    });

    it("shows each severity count once, as the button that filters by it, and none to press where there is nothing to show", () => {
        const buttons = page({}).match(/<button[^>]*aria-pressed[^>]*>.*?<\/button>/g) ?? [];

        expect(buttons.map((button) => [button.replaceAll(/<[^>]+>/g, " ").trim().split(/\s+/).join(" "), button.includes(" disabled")])).toEqual([
            ["hoch 1", false],
            ["mittel 0", true],
            ["niedrig 0", true],
        ]);
    });

    it("shows the count of checks that found nothing only when the report has it", () => {
        expect(page({})).toContain("In Ordnung");
        expect(page({ counts: { high: 1, low: 0, medium: 0 } })).not.toContain("In Ordnung");
    });

    it("names the agency at the head of the rail and keeps the footer line when the report carries branding", () => {
        const html = page({}, { branding: { name: "Muster Agentur" } });

        expect(html).toContain("Muster Agentur");
        expect(html).toContain("data-report-brand");
        expect(page({})).not.toContain("data-report-brand");
    });

    it("says that part of the check did not run, and links the contents to it, only when something could not be checked", () => {
        const partly = page({}, {}, 2);

        expect(partly).toContain("Teilweise geprüft");
        expect(partly).toContain('href="#nt-h"');
        expect(page({})).not.toContain("Teilweise geprüft");
    });
});
