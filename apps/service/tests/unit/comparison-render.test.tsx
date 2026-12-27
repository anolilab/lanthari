import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SITE_URL } from "../../src/brand";
import { ComparisonIndex } from "../../src/components/comparison/comparison-index";
import { ComparisonPage } from "../../src/components/comparison/comparison-page";
import { comparisonHead, comparisonIndexHead } from "../../src/components/comparison/comparison-head";
import type { ComparisonSummary } from "../../src/lib/comparison/entries";

/** What a reader sees of the comparison section: the index with its groups and the page with its date line and sources. */

const entry = (slug: string, tool: string, extra: Partial<ComparisonSummary> = {}): ComparisonSummary => ({
    checked: "2026-12-12",
    description: `${tool} ist ein Werkzeug. Der zweite Satz steht nicht im Index.`,
    draft: false,
    group: "scanner",
    lang: "de",
    published: "2026-12-12",
    slug,
    sources: [
        { label: "Preisseite", url: "https://example.com/preise" },
        { label: "Dokumentation", url: "https://example.com/docs" },
    ],
    tags: [],
    title: `Lanthari und ${tool}`,
    tool,
    ...extra,
});

const i18n = setupI18n({ locale: "de", messages: { de: {} } });

/** The links need a router; a memory router with one catch-all route is enough to render them. */
const render = async (node: ReactNode): Promise<string> => {
    const root = createRootRoute({ component: () => node });
    const router = createRouter({
        history: createMemoryHistory({ initialEntries: ["/"] }),
        routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: "/" })]),
    });

    await router.load();

    return renderToString(createElement(I18nProvider, { i18n }, createElement(RouterProvider, { router })));
};

describe("the index of the comparisons", () => {
    it("has the H1 'Alle Vergleiche' and the two group headings, each entry a link to its page with the first sentence only", async () => {
        const html = await render(
            createElement(ComparisonIndex, {
                entries: [entry("tool-a", "Werkzeug A"), entry("tool-b", "Werkzeug B", { group: "banner" })],
                locale: "de",
            }),
        );

        expect(html).toMatch(/<h1[^>]*>[^<]*Alle Vergleiche/u);
        expect(html).toContain("Website-Check- und Barrierefreiheits-Scanner");
        expect(html).toContain("Cookie-Banner-Plattformen");
        expect(html.indexOf("Website-Check- und")).toBeLessThan(html.indexOf("Cookie-Banner-Plattformen"));
        expect(html).toMatch(/<a[^>]*href="\/vergleich\/tool-a"[^>]*>Werkzeug A<\/a>/u);
        expect(html).toContain("Werkzeug A ist ein Werkzeug.");
        expect(html).not.toContain("Der zweite Satz");
    });

    it("links to the English section for an English list", async () => {
        const html = await render(createElement(ComparisonIndex, { entries: [entry("tool-a", "Tool A", { lang: "en" })], locale: "en" }));

        expect(html).toContain('href="/en/compare/tool-a"');
    });

    it("leaves out a group that has no entry and says so when there is none at all", async () => {
        const one = await render(createElement(ComparisonIndex, { entries: [entry("tool-a", "Werkzeug A")], locale: "de" }));
        const none = await render(createElement(ComparisonIndex, { entries: [], locale: "de" }));

        expect(one).not.toContain("Cookie-Banner-Plattformen");
        expect(none).toContain("Noch keine Vergleiche.");
        expect(none).toMatch(/<h1/u);
    });

    it("does not offer a contact line, because the site has no contact page to link to", async () => {
        expect(await render(createElement(ComparisonIndex, { entries: [entry("a", "A")], locale: "de" }))).not.toContain("Du nutzt etwas anderes");
    });
});

describe("a comparison page", () => {
    it("has the title as H1, the date line under it, the body, and the sources with their date at the end", async () => {
        const html = await render(
            createElement(ComparisonPage, { page: entry("tool-a", "Werkzeug A"), children: createElement("p", undefined, "Der Text der Seite.") }),
        );

        expect(html).toMatch(/<h1[^>]*>Lanthari und Werkzeug A<\/h1>/u);
        expect(html).toMatch(/Stand der Angaben zu Werkzeug A: (<!-- -->)?<time[^>]*datetime="2026-12-12"[^>]*>12\. Dezember 2026<\/time>/iu);
        expect(html).toMatch(/Quellen, geprüft am (<!-- -->)?<time[^>]*>12\. Dezember 2026<\/time>/u);
        expect(html).toContain('href="https://example.com/preise"');
        expect(html.indexOf("Der Text der Seite.")).toBeLessThan(html.indexOf("Quellen, geprüft am"));
        expect(html.indexOf("Stand der Angaben")).toBeLessThan(html.indexOf("Der Text der Seite."));
    });

    it("links back to the index of its own language", async () => {
        const de = await render(createElement(ComparisonPage, { page: entry("a", "A"), children: undefined }));
        const en = await render(createElement(ComparisonPage, { page: entry("a", "A", { lang: "en" }), children: undefined }));

        expect(de).toContain('href="/vergleich"');
        expect(en).toContain('href="/en/compare"');
    });
});

describe("the head of the index of the comparisons", () => {
    const robots = (head: ReturnType<typeof comparisonIndexHead>): unknown => head.meta.find((tag) => "name" in tag && tag.name === "robots");

    it("is noindex while there is no comparison to list, and indexable with one", () => {
        expect(robots(comparisonIndexHead({ entries: [], i18n, locale: "de" }))).toStrictEqual({ content: "noindex, follow", name: "robots" });
        expect(robots(comparisonIndexHead({ entries: [entry("tool-a", "Werkzeug A")], i18n, locale: "de" }))).toBeUndefined();
        expect(robots(comparisonIndexHead({ entries: undefined, i18n, locale: "de" }))).toBeUndefined();
    });
});

describe("the head of a comparison page", () => {
    it("is empty for a page that was not found", () => {
        expect(comparisonHead(undefined)).toStrictEqual({});
    });

    it("has the canonical address of its own language, and both languages and x-default when the other language has it too", () => {
        const head = comparisonHead({ page: entry("tool-a", "Werkzeug A"), twin: true });

        expect(head.links).toContainEqual({ href: `${SITE_URL}/vergleich/tool-a`, rel: "canonical" });
        expect(head.links?.filter((link) => link.rel === "alternate").map((link) => [link.hrefLang, link.href])).toStrictEqual([
            ["de", `${SITE_URL}/vergleich/tool-a`],
            ["en", `${SITE_URL}/en/compare/tool-a`],
            ["x-default", `${SITE_URL}/vergleich/tool-a`],
        ]);
    });

    it("names no alternates when the other language has no version, because they would point at a 404", () => {
        const head = comparisonHead({ page: entry("tool-a", "Tool A", { lang: "en" }), twin: false });

        expect(head.links).toStrictEqual([{ href: `${SITE_URL}/en/compare/tool-a`, rel: "canonical" }]);
    });

    it("is noindex for a draft, and carries the Article data", () => {
        const head = comparisonHead({ page: entry("tool-a", "Werkzeug A", { draft: true }), twin: false });

        expect(head.meta).toContainEqual({ content: "noindex, follow", name: "robots" });
        expect(head.scripts?.[0]?.type).toBe("application/ld+json");
        expect(JSON.parse(head.scripts?.[0]?.children ?? "{}")).toMatchObject({ "@type": "Article", inLanguage: "de" });
    });
});
