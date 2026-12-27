import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ReportView } from "../../src/components/report/report-view";
import { readLocations, readReport } from "../../lunora/lib/report";
import { report } from "../support/report";

/** The picture of an element in the report: shown beside its place only where the page may read it and the check took one. */

const PAGE = "https://kunde.example.de/";
const ID = "c".repeat(32);
const IMAGE = { height: 120, id: ID, width: 300 };
const observation = `Die Regel \`image-alt\` meldet Elemente auf \`${PAGE}\` bei \`img.logo\`.`;
const base = report({ findings: [{ observation, ruleId: "a11y-violation", severity: "high" }] });

const withPlaces = (locations: unknown) => ({ ...base, findings: [{ ...base.findings[0], locations, locationsTotal: 2, title: "Bild ohne Text" }] });

const i18n = setupI18n({ locale: "de", messages: { de: {} } });
const html = (value: unknown, shotUrl?: (id: string) => string): string => {
    const parsed = readReport(JSON.stringify(value));

    if (parsed === undefined) {
        throw new Error("not a report");
    }

    return renderToStaticMarkup(createElement(I18nProvider, { i18n }, createElement(ReportView, { report: parsed, shotUrl, siteName: "kunde.example.de" })));
};

const url = (id: string): string => `/report-shots/run_1/${id}`;
const pictured = withPlaces([
    { image: IMAGE, page: PAGE, selector: "img.logo", snippet: "<img>" },
    { page: PAGE, selector: "img.other", snippet: "<img>" },
]);

describe("the picture of an element", () => {
    it("is shown beside its place in a box of its own shape, loaded when it comes into view, with a text that names the page and the finding", () => {
        const out = html(pictured, url);
        const images = out.match(/<img[^>]*>/g) ?? [];

        // The list on screen and its copy for print.
        expect(images).toHaveLength(2);

        // On screen the picture waits in the closed list; the copy for print loads at once (see report-print.test.tsx).
        expect(images.map((tag) => tag.match(/loading="(\w+)"/)?.[1])).toStrictEqual(["lazy", "eager"]);

        for (const tag of images) {
            expect(tag).toContain(`src="${url(ID)}"`);
            expect(tag).toContain('decoding="async"');
            expect(tag).toContain('width="300"');
            expect(tag).toContain('height="120"');
            expect(tag).toContain("aspect-ratio:300 / 120");
            expect(tag).toContain(`alt="Ausschnitt von ${PAGE} mit dem betroffenen Element zum Befund „Bild ohne Text“"`);
        }
    });

    it("is not shown on a page that is not given an address for it: the client's view, the free check and the example report", () => {
        const out = html(pictured);

        expect(out).not.toContain("<img");
        expect(out).not.toContain(ID);
        expect(out).not.toContain("Die Bilder sind Ausschnitte");
    });

    it("is not shown for a place that has none, and a report from before pictures renders as it did", () => {
        const without = html(withPlaces([{ page: PAGE, selector: "img.logo", snippet: "<img>" }]), url);

        expect(without).not.toContain("<img");
        expect(without).not.toContain("Die Bilder sind Ausschnitte");
        expect(without).toContain("img.logo");
        expect(html(base, url)).not.toContain("<img");
    });

    it("says what the pictures are, once on screen and once in print", () => {
        expect(html(pictured, url).match(/Die Bilder sind Ausschnitte der geprüften Seite/g)).toHaveLength(2);
    });
});

describe("the places of a report read with their pictures", () => {
    const place = { page: PAGE, selector: "img.logo" };

    it("keeps an image with an id of ours and a size within 600 by 400", () => {
        expect(readLocations([{ ...place, image: IMAGE }], 1)?.locations[0]?.image).toStrictEqual(IMAGE);
    });

    it.each([
        ["an id that is not 32 hex characters", { ...IMAGE, id: "../../x" }],
        ["an upper-case id", { ...IMAGE, id: "C".repeat(32) }],
        ["a width over 600", { ...IMAGE, width: 601 }],
        ["a height over 400", { ...IMAGE, height: 401 }],
        ["no size", { id: ID }],
        ["a text", "image"],
    ])("drops %s and keeps the place", (_name, image) => {
        const [first] = readLocations([{ ...place, image }], 1)?.locations ?? [];

        expect(first).toStrictEqual(place);
    });
});
