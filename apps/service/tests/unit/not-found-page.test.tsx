import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { NotFoundPage } from "../../src/components/app/not-found-page";
import { messages as english } from "../../src/locales/en/messages.po";
import { ConsentManagerProvider } from "../../src/providers/consent-provider";

const i18nOf = { de: setupI18n({ locale: "de", messages: { de: {} } }), en: setupI18n({ locale: "en", messages: { en: english } }) };

const html = async (locale: "de" | "en"): Promise<string> => {
    const router = createRouter({ history: createMemoryHistory({ initialEntries: ["/"] }), routeTree: createRootRoute({ component: NotFoundPage }) });

    await router.load();

    return renderToStaticMarkup(createElement(I18nProvider, { i18n: i18nOf[locale] }, createElement(ConsentManagerProvider, undefined, createElement(RouterProvider, { router }))));
};

describe("an address that leads nowhere", () => {
    it.each([
        ["de", "Hier brennt kein Licht.", "Diese Seite gibt es nicht."],
        ["en", "No light on in here.", "This page does not exist."],
    ] as const)("says so in %s, in the product's frame, with the ways on", async (locale, title, reason) => {
        const markup = await html(locale);

        expect(/<h1[^>]*>(.*?)<\/h1>/.exec(markup)?.[1]).toBe(title);
        expect(markup).toContain(reason);
        expect(markup).toContain("<header");

        for (const to of [...(locale === "en" ? ["/en", "/en/check", "/en/support"] : ["/", "/check", "/hilfe"]), "/dashboard", "/privacy"]) {
            expect(markup).toContain(`href="${to}"`);
        }
    });
});
