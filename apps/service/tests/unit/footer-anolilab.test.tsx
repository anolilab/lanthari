import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SiteFooter } from "../../src/components/landing/site-footer";
import { messages as english } from "../../src/locales/en/messages.po";
import { ConsentManagerProvider } from "../../src/providers/consent-provider";

/** The footer names the maker of the product and links to its site. */

const render = async (locale: "de" | "en"): Promise<string> => {
    const i18n = setupI18n({ locale, messages: locale === "en" ? { en: english } : { de: {} } });
    const root = createRootRoute({ component: () => createElement(SiteFooter) });
    const router = createRouter({
        history: createMemoryHistory({ initialEntries: ["/"] }),
        routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: "/" })]),
    });

    await router.load();

    return renderToString(createElement(I18nProvider, { i18n }, createElement(ConsentManagerProvider, undefined, createElement(RouterProvider, { router }))));
};

describe("the footer's line about Anolilab", () => {
    for (const [locale, words] of [
        ["de", "Ein Produkt von"],
        ["en", "A product by"],
    ] as const) {
        it(`reads "${words}", links the mark and the name to anolilab.com and hides the mark from screen readers, in ${locale}`, async () => {
            const html = await render(locale);
            const anchor = /<a\b[^>]*href="https:\/\/anolilab\.com"[^>]*>(.*?)<\/a>/u.exec(html);

            expect(html).toContain(words);
            expect(anchor).not.toBeNull();
            expect(anchor?.[0]).toContain('rel="noopener"');
            expect(anchor?.[1]).toContain("<svg");
            expect(anchor?.[1]).toContain('aria-hidden="true"');
            expect(anchor?.[1]).toContain("Anolilab");
        });
    }
});
