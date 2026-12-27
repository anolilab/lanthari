import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { LIMITS } from "../../lunora/lib/public-check-limits";
import { messages as english } from "../../src/locales/en/messages.po";

vi.mock("~/hooks/use-posthog", () => ({ usePostHog: () => ({ capture: () => undefined }) }));
vi.mock("~/components/landing/public-frame", () => ({ PublicFrame: ({ children }: { children: unknown }) => createElement("div", null, children as never) }));

const i18n = setupI18n({ locale: "de", messages: { de: {} } });

/** A component inside a router that knows the terms page, as markup. */
const render = async (path: string, component: unknown): Promise<string> => {
    const root = createRootRoute();
    const routes = [path, "/terms"].map((to) => createRoute({ component: to === path ? (component as never) : () => null, getParentRoute: () => root, path: to }));
    const router = createRouter({ history: createMemoryHistory({ initialEntries: [path] }), routeTree: root.addChildren(routes) });

    await router.load();

    return renderToStaticMarkup(createElement(I18nProvider, { i18n }, createElement(RouterProvider, { router })));
};

describe("the notice on the free check", () => {
    it("is under the button of the check page, links to the terms, and says how long the report is kept", async () => {
        const { PublicCheckPage } = await import("../../src/components/pages/check-page");

        const html = await render("/check", PublicCheckPage);

        expect(html.indexOf("Es gelten die")).toBeGreaterThan(html.indexOf("Prüfen</button>"));
        expect(html).toMatch(/href="\/terms"[^>]*>Nutzungsbedingungen<\/a>\s*\(Prüfung ohne Konto\)\. Der Bericht wird 7 Tage gespeichert\./);
    });

    it("states the limits of the free check from the constants the server enforces, on the page and in English", async () => {
        const { PublicCheckPage } = await import("../../src/components/pages/check-page");
        const { freeCheckLimitNote } = await import("../../src/components/topics/shared");

        const html = await render("/check", PublicCheckPage);
        const de = `Die kostenlose Prüfung ist begrenzt: ${LIMITS.hourPerVisitor} pro Stunde und ${LIMITS.dayPerVisitor} pro Tag für dich, ${new Intl.NumberFormat("de").format(LIMITS.globalPerMonth)} im Monat für alle zusammen.`;
        const en = `The free check is limited: ${LIMITS.hourPerVisitor} an hour and ${LIMITS.dayPerVisitor} a day for you, ${new Intl.NumberFormat("en").format(LIMITS.globalPerMonth)} a month for everyone together.`;

        expect(html).toContain(de);
        expect(freeCheckLimitNote(setupI18n({ locale: "en", messages: { en: english } }))).toBe(en);
    });

    it("is under the button of the start page's form, which posts to that check, and adds no claim about storage there", async () => {
        const { CheckForm } = await import("../../src/components/landing/check-form");
        const html = await render("/", CheckForm);

        expect(html.indexOf("Es gelten die")).toBeGreaterThan(html.indexOf("</button>"));
        expect(html).toContain('action="/check"');
        expect(html).toMatch(/href="\/terms"[^>]*>Nutzungsbedingungen<\/a>\s*\(Prüfung ohne Konto\)\./);
        expect(html).not.toContain("nicht gespeichert");
    });
});
