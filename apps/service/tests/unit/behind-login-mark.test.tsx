import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BehindLoginMark } from "../../src/components/app/marks";
import { ReportView } from "../../src/components/report/report-view";
import { isBehindLogin } from "../../lunora/lib/findings";
import { readReport } from "../../lunora/lib/report";
import { report } from "../support/report";

/** What a reader sees of the area behind the login: the mark on its observations, the pages read, and the way to the settings when the login did not work. */

const PAGE = "https://kunde.example.de/konto";

const i18n = setupI18n({ locale: "de", messages: { de: {} } });

const render = (node: ReturnType<typeof createElement>): string => renderToStaticMarkup(createElement(I18nProvider, { i18n }, node));

const base = report({ findings: [{ observation: `Hinter dem Login: Regel \`image-alt\` auf \`${PAGE}\`.`, ruleId: "a11y-logged-in-violation", severity: "high" }, { observation: "Ohne Login: `x`", ruleId: "seo-title-missing", severity: "low" }] });

const view = (extra: Record<string, unknown>) => {
    const parsed = readReport(JSON.stringify({ ...base, ...extra }));

    if (parsed === undefined) {
        throw new Error("not a report");
    }

    return parsed;
};

const html = (extra: Record<string, unknown>, settingsHref?: string) => render(createElement(ReportView, { report: view(extra), settingsHref, siteName: "kunde.example.de" }));

describe("the mark of an observation behind the login", () => {
    it("is the words 'hinter dem Login', and only on the observation of a page behind it", () => {
        expect(isBehindLogin("a11y-logged-in-violation")).toBe(true);
        expect(isBehindLogin("a11y-violation")).toBe(false);
        expect(render(createElement(BehindLoginMark))).toContain("hinter dem Login");

        const text = html({});
        const rows = text.split("<li ").filter((row) => /^[^>]* id="f-/.test(row));

        expect(rows.filter((row) => row.includes("hinter dem Login"))).toHaveLength(1);
        expect(rows.find((row) => row.includes("a11y-logged-in-violation") || row.includes("image-alt"))).toContain("hinter dem Login");
    });
});

describe("the coverage and the way to the settings", () => {
    const read = { fine: [{ observation: `Hinter dem Login wurden 2 Seiten gelesen: \`${PAGE}, ${PAGE}/bestellungen\`.`, ruleId: "a11y-logged-in-read" }] };
    const failed = { notTested: [{ group: "accessibility", id: "N1", reason: "Anmeldung fehlgeschlagen: Benutzername oder Passwort wurden nicht angenommen.", reasonCode: "login-failed", ruleId: "a11y-logged-in-not-checked", state: "not-tested", title: "…" }] };

    it("lists the pages read behind the login", () => {
        const text = html(read);

        expect(text).toContain("Hinter dem Login gelesen:");
        expect(text).toContain(`${PAGE}, ${PAGE}/bestellungen`);
        expect(html({})).not.toContain("Hinter dem Login gelesen:");
    });

    it("says a login that could not be made is not checked, with the reason and a link to the settings", () => {
        const text = html(failed, "/sites/s1?tab=settings");

        expect(text).toContain("Anmeldung fehlgeschlagen");
        expect(text).toContain('href="/sites/s1?tab=settings"');
    });

    it("has no link where the reader has no settings, or when the login is not the reason", () => {
        expect(html(failed)).not.toContain("tab=settings");
        expect(html({ notTested: [{ ...failed.notTested[0], reasonCode: "browser-unavailable" }] }, "/sites/s1?tab=settings")).not.toContain("tab=settings");
    });
});
