import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { A11yCoverageLine, A11yRunLine } from "../../src/components/app/a11y-coverage";

/** What a reader is told of the accessibility pages covered: only what the stored data holds, never a figure for the whole site. */

const i18n = setupI18n({ locale: "de", messages: { de: {} } });

const html = (node: ReactNode): string => renderToStaticMarkup(createElement(I18nProvider, { i18n }, node));

describe("the accessibility line of a website", () => {
    it("says how many of the rotation's pages some check has scanned so far", () => {
        const line = html(createElement(A11yCoverageLine, { coverage: { scanned: 31, total: 91 }, lastRunScanned: 12 }));

        expect(line).toContain("Barrierefreiheit: 31 von 91 Seiten bisher geprüft");
        expect(line).not.toContain("letzten Lauf");
    });

    it("says what the last check scanned, and no 'so far', for a plan whose pages do not rotate", () => {
        const line = html(createElement(A11yCoverageLine, { coverage: { scanned: 10 }, lastRunScanned: 10 }));

        expect(line).toContain("Barrierefreiheit: 10 Seiten im letzten Lauf");
        expect(line).not.toContain("bisher");
        expect(html(createElement(A11yCoverageLine, { coverage: { scanned: 1 }, lastRunScanned: 1 }))).toContain("Barrierefreiheit: 1 Seite im letzten Lauf");
    });

    it("says nothing for a site without a record, and nothing for a plan without rotation whose last check has no figure", () => {
        expect(html(createElement(A11yCoverageLine, { coverage: undefined, lastRunScanned: 10 }))).toBe("");
        expect(html(createElement(A11yCoverageLine, { coverage: { scanned: 10 }, lastRunScanned: undefined }))).toBe("");
    });
});

describe("the accessibility line of a run", () => {
    it("says how many pages the run's accessibility step scanned", () => {
        expect(html(createElement(A11yRunLine, { scanned: 40 }))).toContain("Barrierefreiheit, in diesem Lauf: 40 Seiten");
        expect(html(createElement(A11yRunLine, { scanned: 1 }))).toContain("in diesem Lauf: 1 Seite");
    });

    it("says nothing for a run that has no figure", () => {
        expect(html(createElement(A11yRunLine, { scanned: undefined }))).toBe("");
    });
});
