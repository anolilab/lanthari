import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ReportView } from "../../src/components/report/report-view";
import { readReport, readServices } from "../../lunora/lib/report";
import { report } from "../support/report";

/** What a reader sees of the services the start page called: no section, "not measured", "nothing called", or the lists. */

const i18n = setupI18n({ locale: "de", messages: { de: {} } });

const page = (extra: Record<string, unknown>): string => {
    const view = readReport(JSON.stringify({ ...report({}), ...extra }));

    if (view === undefined) {
        throw new Error("the fixture report must parse");
    }

    return renderToStaticMarkup(createElement(I18nProvider, { i18n }, createElement(ReportView, { report: view, siteName: "example.test" })));
};

const MEASURED = {
    known: [{ hosts: ["fonts.googleapis.com", "fonts.gstatic.com"], name: "Google Fonts", role: "fonts" }],
    measured: true,
    unknown: ["pixel.example.test"],
};

describe("readServices", () => {
    it("reads the engine's shape and fills the count of left-out hosts with zero", () => {
        expect(readServices(MEASURED)).toStrictEqual({ ...MEASURED, framed: [], moreUnknown: 0 });
        expect(readServices({ ...MEASURED, moreUnknown: 3 })?.moreUnknown).toBe(3);
    });

    it("refuses anything else, so an old or odd report simply has no section", () => {
        expect(readServices(undefined)).toBeUndefined();
        expect(readServices("services")).toBeUndefined();
        expect(readServices({ ...MEASURED, measured: "yes" })).toBeUndefined();
        expect(readServices({ ...MEASURED, known: [{ name: "", role: "fonts", hosts: [] }] })).toBeUndefined();
        expect(readServices({ ...MEASURED, unknown: [1] })).toBeUndefined();
    });

    it("caps both lists whatever the engine sent", () => {
        const many = Array.from({ length: 80 }, (_, index) => `h${String(index)}.example.test`);
        const read = readServices({ framed: many, known: [], measured: true, unknown: many });

        expect(read?.unknown).toHaveLength(40);
        expect(read?.framed).toHaveLength(40);
    });
});

describe("the services section of a report", () => {
    it("is absent from a report made before the engine sent it", () => {
        expect(page({})).not.toContain("Dienste beim Laden der Startseite");
    });

    it("says it was not measured when the browser step did not run", () => {
        const html = page({ services: { known: [], measured: false, unknown: [] } });

        expect(html).toContain("Dienste beim Laden der Startseite");
        expect(html).toContain("Nicht geprüft");
    });

    it("says nothing was called when the page called no other host", () => {
        expect(page({ services: { known: [], measured: true, unknown: [] } })).toContain("keine Anfrage an fremde Hosts");
    });

    it("lists a known service with its role and hosts, and an unknown host apart, without calling it a finding", () => {
        const html = page({ services: MEASURED });

        expect(html).toContain("Google Fonts");
        expect(html).toContain("Schriften");
        expect(html).toContain("fonts.gstatic.com");
        expect(html).toContain("Nicht in unserer Liste");
        expect(html).toContain("pixel.example.test");
        expect(html).toContain("keine Beobachtung");
    });

    it("lists frames apart and does not say nothing was called when only a frame was asked for", () => {
        const html = page({ services: { framed: ["www.youtube-nocookie.com"], known: [], measured: true, unknown: [] } });

        expect(html).toContain("Eingebettete Rahmen, nicht geladen");
        expect(html).toContain("www.youtube-nocookie.com");
        expect(html).not.toContain("keine Anfrage an fremde Hosts");
    });

    it("shows a role the page does not know as Sonstiges, and counts hosts left out", () => {
        const html = page({ services: { known: [{ hosts: ["a.example.test"], name: "Neu", role: "teleport" }], measured: true, moreUnknown: 4, unknown: ["b.example.test"] } });

        expect(html).toContain("Sonstiges");
        expect(html).toContain("4 weitere Hosts");
    });
});

describe("the policy gaps and consent states of a report", () => {
    it("shows the privacy policy gap with its policy sentence and the loaded service", () => {
        const html = page({
            policyServices: {
                policyUrl: "https://example.test/datenschutz",
                services: [{ confidence: "confirmed", hosts: ["www.googletagmanager.com"], name: "Google Tag Manager", snippet: "Empfänger sind Drittanbieter.", status: "missing" }],
                status: "compared",
            },
            services: { known: [{ hosts: ["www.googletagmanager.com"], name: "Google Tag Manager", role: "analytics" }], measured: true, unknown: [] },
        });

        expect(html).toContain("Abgleich mit der Datenschutzerklärung");
        expect(html).toContain("Google Tag Manager");
        expect(html).toContain("Empfänger sind Drittanbieter.");
        expect(html).toContain("https://example.test/datenschutz");
    });

    it("says the policy could not be read for the comparison when the engine sent no usable policy", () => {
        const html = page({
            policyServices: { policyUrl: "https://example.test/datenschutz", services: [], status: "no-policy" },
            services: { known: [{ hosts: ["www.googletagmanager.com"], name: "Google Tag Manager", role: "analytics" }], measured: true, unknown: [] },
        });

        expect(html).toContain("konnte für diesen Abgleich nicht gelesen werden");
        expect(html).toContain("https://example.test/datenschutz");
    });

    it("shows a before/after consent state and the note for an owner-named legal page", () => {
        const html = page({
            consentStates: [
                {
                    after: { framed: [], known: [{ hosts: ["www.youtube-nocookie.com"], name: "YouTube", role: "video" }], measured: true, unknown: [] },
                    before: { framed: [], known: [{ hosts: ["fonts.googleapis.com"], name: "Google Fonts", role: "fonts" }], measured: true, unknown: [] },
                    state: "reject",
                },
            ],
            ownerLegalPages: { privacy: "/datenschutz" },
        });

        expect(html).toContain("Vor und nach der Wahl im Cookie-Banner");
        expect(html).toContain("Ablehnen");
        expect(html).toContain("Google Fonts");
        expect(html).toContain("YouTube");
        expect(html).toContain("Für diesen Bericht wurden die Rechtsseiten");
        expect(html).toContain("/datenschutz");
    });

    it("shows the not-stored line for an old report with services and no policy text", () => {
        const html = page({ services: { known: [], measured: true, unknown: [] } });

        expect(html).toContain("lag für diesen Lauf nicht gespeichert vor");
    });
});
