import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ReportView } from "../../src/components/report/report-view";
import { anchorOf, changeBetween, settleRun, storedFindings } from "../../lunora/lib/findings";
import { workItem } from "../../lunora/mcp/views";
import { readLocations, readReport } from "../../lunora/lib/report";
import { report } from "../support/report";

/** The places of a finding: read defensively, shown beside the observation, and no part of its key. */

const PAGE = "https://kunde.example.de/";
const place = (index: number, page = PAGE) => {
    return { page, selector: `img.bild-${String(index)}`, snippet: `<img class="bild-${String(index)}">` };
};

const observation = `Die Regel \`image-alt\` meldet Elemente auf \`${PAGE}\` bei \`img.bild-0\`. Der Ausschnitt lautet \`<img class="bild-0">\`.`;
const base = report({ findings: [{ observation, ruleId: "a11y-violation", severity: "high" }] });

const withPlaces = (locations: unknown, locationsTotal?: unknown) => {
    return { ...base, findings: [{ ...base.findings[0], locations, ...(locationsTotal === undefined ? {} : { locationsTotal }) }] };
};

const view = (value: unknown) => {
    const parsed = readReport(JSON.stringify(value));

    if (parsed === undefined) {
        throw new Error("not a report");
    }

    return parsed;
};

const i18n = setupI18n({ locale: "de", messages: { de: {} } });
const html = (value: unknown): string => renderToStaticMarkup(createElement(I18nProvider, { i18n }, createElement(ReportView, { report: view(value), siteName: "kunde.example.de" })));

describe(readLocations, () => {
    it("keeps places in the engine's shape and never fewer than the total says it listed", () => {
        expect(readLocations([place(0), place(1)], 9)).toStrictEqual({ locations: [place(0), place(1)], locationsTotal: 9 });
        expect(readLocations([place(0), place(1)], undefined)?.locationsTotal).toBe(2);
        expect(readLocations([place(0), place(1)], 1)?.locationsTotal).toBe(2);
        expect(readLocations([place(0)], "many")?.locationsTotal).toBe(1);
    });

    it("drops what is not a place, cuts the text and the list, and returns nothing when nothing is left", () => {
        expect(readLocations(undefined, 3)).toBeUndefined();
        expect(readLocations("x", 3)).toBeUndefined();
        expect(readLocations([{ page: PAGE }, { selector: "a" }, null, 7, { page: "", selector: "a" }], 3)).toBeUndefined();
        expect(readLocations([{ page: PAGE, selector: "a", snippet: "" }], 1)?.locations).toStrictEqual([{ page: PAGE, selector: "a" }]);
        expect(readLocations([{ page: PAGE, selector: "s".repeat(500), snippet: "x".repeat(500) }], 1)?.locations[0]).toMatchObject({ selector: "s".repeat(300), snippet: "x".repeat(300) });
        expect(readLocations(Array.from({ length: 40 }, (_, index) => place(index)), 40)?.locations).toHaveLength(25);
    });
});

describe("the places in a stored report", () => {
    it("do not change the key: the same finding with and without them is the same finding", () => {
        const without = storedFindings(base)[0]?.key;
        const many = storedFindings(withPlaces(Array.from({ length: 25 }, (_, index) => place(index)), 112) as unknown as typeof base)[0]?.key;

        expect(without).toBe(`a11y-violation|<img class="bild-0">|${PAGE}|image-alt|img.bild-0`);
        expect(many).toBe(without);
        expect(anchorOf(view(withPlaces([place(0)]) as unknown).findings[0] as never)).toBe(without);
    });

    it("make no new and no fixed finding between two checks that differ only in them", () => {
        const earlier = storedFindings(withPlaces([place(0)], 1) as unknown as typeof base);
        const later = storedFindings(withPlaces(Array.from({ length: 25 }, (_, index) => place(index)), 112) as unknown as typeof base);

        expect(changeBetween({ findings: earlier, rulesVersion: 27 }, { findings: later, rulesVersion: 27 })).toMatchObject({ fixed: [], new: [], unchanged: 1 });
        expect(settleRun({ at: 1, findings: earlier, rulesVersion: 27, runId: "a" }, { findings: later, rulesVersion: 27 }, { judged: new Set([PAGE]) }).diff).toMatchObject({ fixed: [], new: [], unchanged: 1 });
    });

    it("reach the report view and the work item, and a malformed list is dropped there", () => {
        const read = view(withPlaces([place(0), { page: 3 }, place(1, `${PAGE}kontakt`)], 30)).findings[0];

        expect(read?.locations).toStrictEqual([place(0), place(1, `${PAGE}kontakt`)]);
        expect(read?.locationsTotal).toBe(30);
        expect(workItem(read as never, "open")).toMatchObject({ locations: [place(0), place(1, `${PAGE}kontakt`)], locationsTotal: 30 });
        expect(view(withPlaces("not a list", 30)).findings[0]).not.toHaveProperty("locations");
    });

    it("leave a report without them as it was", () => {
        const read = view(base).findings[0];

        expect(read).not.toHaveProperty("locations");
        expect(read).not.toHaveProperty("locationsTotal");
        expect(workItem(read as never, "open")).not.toHaveProperty("locations");
        expect(html(base)).not.toContain("Betroffene Stellen");
    });
});

describe("the list of affected places", () => {
    it("is a collapsed list with the page, the selector, a copy button and the snippet, and says how many of how many when cut", () => {
        const text = html(withPlaces([place(0), place(1), place(2, `${PAGE}kontakt`)], 112));

        expect(text).toContain("Betroffene Stellen (3 von 112)");
        expect(text).toContain("Gezeigt werden 3 von 112 Stellen.");
        expect(text).toContain("<details");
        expect(text).not.toContain("<details open");
        expect(text).toContain(`href="${PAGE}kontakt"`);
        expect(text).toContain("<code");
        expect(text).toContain("img.bild-2");
        expect(text).toContain("&lt;img class=&quot;bild-2&quot;&gt;");
        expect(text).toContain("img.bild-1 kopieren");
        // The page that holds two elements is named once.
        expect(text.split(`>${PAGE}</a>`)).toHaveLength(3);
    });

    it("does not say it is cut when everything is shown", () => {
        const text = html(withPlaces([place(0), place(1)], 2));

        expect(text).toContain("Betroffene Stellen (2)");
        expect(text).not.toContain("Gezeigt werden");
    });

    it("is open in print: the printout has its own copy of the list, without the buttons", () => {
        const text = html(withPlaces([place(0)], 1));
        const printed = text.slice(text.indexOf("hidden gap-3 print:grid"));

        expect(text).toContain("print:hidden");
        expect(printed).toContain("img.bild-0");
        expect(printed).not.toContain("kopieren");
    });

    it("shows a page address that is no http address as text and never as a link", () => {
        const text = html(withPlaces([{ page: "javascript:alert(1)", selector: "a.x" }], 1));

        expect(text).not.toContain('href="javascript');
        expect(text).toContain("javascript:alert(1)");
    });
});
