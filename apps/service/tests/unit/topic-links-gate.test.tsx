import { readFileSync } from "node:fs";

import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { WhatIsChecked } from "../../src/components/landing/checked";
import { DesktopNav, MobileNav } from "../../src/components/landing/nav-menu";
import { SiteFooter } from "../../src/components/landing/site-footer";
import { TOPIC_IDS, topicPath } from "../../src/lib/topics/entries";
import { buildLlmsTxt } from "../../src/lib/agents/llms-txt";
import { messages as english } from "../../src/locales/en/messages.po";
import { ConsentManagerProvider } from "../../src/providers/consent-provider";

/**
 * The links into the topic pages (start page tiles, product menu, footer, llms.txt) follow the same switch as the sitemap and `noindex`:
 * `TOPIC_PAGES_INDEXED=1`. Without it the pages stay reachable by address and are linked from nowhere.
 */

const i18nOf = { de: setupI18n({ locale: "de", messages: { de: {} } }), en: setupI18n({ locale: "en", messages: { en: english } }) };

/** Renders in a router whose root route has the loader the app's root has; `indexed` is what the switch says, `undefined` is a root without that loader. */
const render = async (node: ReactNode, locale: "de" | "en", indexed?: boolean): Promise<string> => {
    const root = createRootRoute({
        component: () => node,
        ...(indexed === undefined ? {} : { loader: () => ({ agentAccess: { enabled: false, origin: "" }, topicPagesIndexed: indexed }) }),
    });
    const router = createRouter({
        history: createMemoryHistory({ initialEntries: ["/"] }),
        routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: "/" })]),
    });

    await router.load();

    return renderToString(createElement(I18nProvider, { i18n: i18nOf[locale] }, createElement(ConsentManagerProvider, undefined, createElement(RouterProvider, { router }))));
};

const surfaces = (): ReactNode => createElement("div", undefined, createElement(SiteFooter), createElement(MobileNav), createElement(DesktopNav, { anchor: { current: null } }), createElement(WhatIsChecked));
const linksTopic = (html: string, locale: "de" | "en"): boolean => TOPIC_IDS.some((id) => html.includes(`href="${topicPath(locale, id)}"`)) || html.includes(`href="${topicPath(locale)}"`);

describe("the links into the topic pages", () => {
    for (const locale of ["de", "en"] as const) {
        it(`appear nowhere while the switch is off or the root has no loader, in ${locale}`, async () => {
            for (const indexed of [false, undefined]) {
                const html = await render(surfaces(), locale, indexed);

                expect(linksTopic(html, locale)).toBe(false);
                expect(html).not.toMatch(/href="\/(?:pruefen|checks)/u);
            }
        });

        it(`appear in the footer, the menus and the tiles of the start page while the switch is on, in ${locale}`, async () => {
            const html = await render(surfaces(), locale, true);

            for (const id of TOPIC_IDS) {
                expect(html).toContain(`href="${topicPath(locale, id)}"`);
            }

            expect(html).toContain(`href="${topicPath(locale)}"`);
        });
    }

    it("keep the tile's own text and the start page's anchor when off, so the tiles do not lose their place", async () => {
        const html = await render(createElement(WhatIsChecked), "de", false);

        expect(html).toContain('id="group-access"');
        expect(html).toContain("Regeln");
    });

    it("are read in the root route's loader from the same function that decides the sitemap and noindex", () => {
        const root = readFileSync(new URL("../../src/routes/__root.tsx", import.meta.url), "utf8");
        const llms = readFileSync(new URL("../../src/routes/llms[.]txt.tsx", import.meta.url), "utf8");

        expect(root).toContain("fetchSiteFlags");
        expect(llms).toContain("readSiteFlags");
    });

    it("are left out of llms.txt while the switch is off and listed while it is on", () => {
        const access = { enabled: false, origin: "" };

        expect(buildLlmsTxt(access)).not.toContain("/pruefen");
        expect(buildLlmsTxt(access, false)).not.toContain("/pruefen");
        expect(buildLlmsTxt(access, true)).toContain("](/pruefen)");
    });
});
