import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ReadOnlySettings } from "../../src/components/app/site-settings-form";

/**
 * One setting answers "does the accessibility law apply" for Germany and Austria (`bfsgScope`). For a site whose legal area is Austria, and only
 * while the legal area is switched on, the question names the BaFG; for every other site it is the BFSG, as before.
 */

const i18n = setupI18n({ locale: "de", messages: { de: {} } });

const site = (legalArea?: "at" | "ch" | "de") =>
    ({ bfsgScope: "applies", cadence: "weekly", clientName: "Kunde", host: "kunde.example.at", language: "de", minAlertSeverity: "high", recipients: [], ...(legalArea === undefined ? {} : { legalArea }) }) as never;

const html = (legalAreaEnabled: boolean, legalArea?: "at" | "ch" | "de", legalAreaRules = { at: false, ch: false }, extra: Record<string, unknown> = {}): string =>
    renderToStaticMarkup(createElement(I18nProvider, { i18n }, createElement(ReadOnlySettings, { legalAreaEnabled, legalAreaRules, site: { ...site(legalArea), ...extra } as never })));

describe("the scope question in the settings", () => {
    it("names the BaFG for an Austrian site while the legal area is on", () => {
        expect(html(true, "at")).toContain("Gilt das BaFG?");
        expect(html(true, "at")).not.toContain("Gilt das BFSG?");
    });

    it.each([
        ["a German site", true, "de"],
        ["a site with no area", true, undefined],
        ["a Swiss site", true, "ch"],
        ["an Austrian site while the legal area is off", false, "at"],
    ] as const)("names the BFSG for %s", (_name, enabled, area) => {
        expect(html(enabled, area)).toContain("Gilt das BFSG?");
        expect(html(enabled, area)).not.toContain("BaFG");
    });
});

describe("a Swiss site in the settings", () => {
    it("has no BFSG question while its own rules are on, and asks the owner's statement about the EU", () => {
        const on = html(true, "ch", { at: false, ch: true }, { euTarget: true });

        expect(on).not.toContain("Gilt das BFSG?");
        expect(on).not.toContain("BaFG");
        expect(on).toContain("Angeboten in der EU oder Verhalten beobachtet?");
        expect(on).toContain("ja");
        expect(html(true, "ch", { at: false, ch: true })).toContain("nein");
    });

    it("keeps the BFSG question while its own rules are off, and shows no statement about the EU for any other area or while the switch is off", () => {
        expect(html(true, "ch", { at: false, ch: false })).toContain("Gilt das BFSG?");

        for (const [enabled, area] of [
            [true, "de"],
            [true, "at"],
            [false, "ch"],
        ] as const) {
            expect(html(enabled, area, { at: true, ch: true })).not.toContain("Angeboten in der EU");
        }
    });
});
