import { readFileSync } from "node:fs";

import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement, Fragment } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { Channels } from "../../src/components/landing/channels";
import { WhatIsChecked } from "../../src/components/landing/checked";
import { Faq } from "../../src/components/landing/faq";
import { Features } from "../../src/components/landing/features";
import { Hero } from "../../src/components/landing/hero";
import { Plans } from "../../src/components/landing/pricing";
import { Principles } from "../../src/components/landing/principle";
import { messages as english } from "../../src/locales/en/messages.po";

const agentAccess = vi.hoisted(() => ({ enabled: false }));

// The hero reads what the root route's loader found; rendered alone there is no router, so the test says whether the agent pages exist.
vi.mock("../../src/hooks/use-agent-access", () => ({ useAgentAccess: () => ({ enabled: agentAccess.enabled, origin: "" }) }));
// The claims below are the ones of plans that can be bought; `paid-plans.test.tsx` reads the ones that hold until then.
vi.mock("../../src/hooks/use-paid-plans", () => ({ usePaidPlansOnSale: () => true }));

/** What the first screen of the start page says, in both languages: who it is for, what runs where, and no more than the code does. */

const i18nOf = { de: setupI18n({ locale: "de", messages: { de: {} } }), en: setupI18n({ locale: "en", messages: { en: english } }) };

/** The hero as markup. Its links go through the router, so it is rendered inside one. */
const html = async (locale: "de" | "en"): Promise<string> => {
    const root = createRootRoute({ component: () => createElement(Hero) });
    const router = createRouter({
        history: createMemoryHistory({ initialEntries: ["/"] }),
        routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: "/" })]),
    });

    await router.load();

    return renderToString(createElement(I18nProvider, { i18n: i18nOf[locale] }, createElement(RouterProvider, { router })));
};

const text = async (locale: "de" | "en"): Promise<string> =>
    (await html(locale))
        .replaceAll(/<[^>]*>/gu, " ")
        .replaceAll("&#x27;", "'")
        .replaceAll(/\s+/gu, " ");

describe("the hero of the start page", () => {
    it("names the buyer and the outcome in German: pipeline, coding agent as a work order, the history", async () => {
        const german = await text("de");

        expect(german).toContain("Für Entwickler und kleine Agenturen");
        expect(german).toContain("Der Website-Check für deine Pipeline und deinen Coding-Agenten.");
        expect(german).toContain("Deine Pipeline startet den Check über die API (in Pro und Agency)");
        expect(german).toContain("dein Coding-Agent liest die Beobachtungen über MCP oder die API als Arbeitsauftrag");
        expect(german).toContain("der Verlauf zeigt, was sich seit dem letzten Lauf geändert hat");
    });

    it("says the same in English, from the catalog and not from the German text", async () => {
        const englishText = await text("en");

        expect(englishText).toContain("For developers and small agencies");
        expect(englishText).toContain("The website check for your pipeline and your coding agent.");
        expect(englishText).toContain("Your pipeline starts the check through the API (in Pro and Agency)");
        expect(englishText).toContain("your coding agent reads the findings as a work order through MCP or the API");
        expect(englishText).toContain("the history shows what has changed since the last run");
        expect(englishText).not.toMatch(/\b(Pipeline startet|Beobachtungen|Arbeitsauftrag|Entwickler)\b/u);
    });

    it("keeps the free check on the first screen", async () => {
        for (const locale of ["de", "en"] as const) {
            expect(await html(locale)).toContain('id="check"');
        }
    });

    it("links the rules per law to the section of the start page that has them", async () => {
        const section = await html("de");

        expect(section).toMatch(/href="\/#rules-per-law"/u);
        expect(readFileSync(new URL("../../src/components/landing/checked.tsx", import.meta.url), "utf8")).toContain('id="rules-per-law"');
    });

    it("promises no result and names no other product", async () => {
        for (const locale of ["de", "en"] as const) {
            expect(await text(locale)).not.toMatch(/rechtssicher|abmahnsicher|konform|compliant|compliance|garantiert|guarantee/iu);
        }
    });
});

describe("the page's title and description", () => {
    const source = readFileSync(new URL("../../src/components/pages/page-heads.ts", import.meta.url), "utf8");

    it("name the buyer, and the API with its plans", () => {
        expect(source).toContain("msg`Website-Check für Pipeline und Coding-Agent`");
        expect(source).toContain("für Entwickler und kleine Agenturen");
        expect(source).toContain("über die API (Pro und Agency)");
        expect(source).toContain("über MCP oder die API");
        expect(source).not.toMatch(/rechtssicher|konform|compliant|garantiert/iu);
    });

    it("links the agent page only while the MCP server is on", async () => {
        agentAccess.enabled = false;
        expect(await text("de")).not.toContain("KI-Agenten anbinden");

        agentAccess.enabled = true;
        expect(await text("de")).toContain("KI-Agenten anbinden");
        expect(await text("en")).not.toContain("KI-Agenten anbinden");

        agentAccess.enabled = false;
    });
});

describe("the anchors of the start page", () => {
    const read = (file: string): string => readFileSync(new URL(`../../src/components/landing/${file}.tsx`, import.meta.url), "utf8");

    it("exist for every link that jumps to one, in the menu, the footer and the blocks of the page", async () => {
        // The blocks link to each other, so they are rendered inside a router.
        const page = createElement(Fragment, undefined, ...[Hero, WhatIsChecked, Features, Channels, Principles, Plans, Faq].map((section) => createElement(section)));
        const root = createRootRoute({ component: () => page });
        const router = createRouter({
            history: createMemoryHistory({ initialEntries: ["/"] }),
            routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: "/" })]),
        });

        await router.load();

        const html = renderToString(createElement(I18nProvider, { i18n: i18nOf.de }, createElement(RouterProvider, { router })));
        const ids = new Set([...html.matchAll(/\sid="([^"]+)"/gu)].map((match) => match[1]));
        const hashes = ["nav-menu", "site-footer", "features"].flatMap((file) => [...read(file).matchAll(/hash[=:] ?"([^"]+)"/gu)].map((match) => match[1]));

        expect(hashes.length).toBeGreaterThan(5);

        for (const hash of hashes) {
            expect(ids.has(hash ?? ""), `no block with the id "${hash}"`).toBe(true);
        }
    });
});
