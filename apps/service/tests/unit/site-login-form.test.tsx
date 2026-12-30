import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { SiteLogin } from "../../src/components/app/site-login";

// Rendered alone there is no connection: the query answers a verified site on a plan with logins and no login yet.
vi.mock("@lunora/react", () => ({
    useAction: () => ({ call: vi.fn(), pending: false }),
    useMutation: () => ({ mutate: vi.fn(), pending: false }),
    useQuery: () => ({ available: true, included: true, login: null, verified: true }),
}));

const ASSURANCE = "Der Betreiber dieser Website hat dem Login durch Lanthari zugestimmt. Das Konto ist ein eigens für die Prüfung angelegtes Testkonto ohne Zugriff auf Daten, die Lanthari nicht lesen darf.";

const render = async (): Promise<string> => {
    const root = createRootRoute({ component: () => createElement(SiteLogin, { canManage: true, shard: { shardKey: "org" }, siteId: "site1" }) });
    const router = createRouter({ history: createMemoryHistory({ initialEntries: ["/"] }), routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: "/" })]) });

    await router.load();

    return renderToStaticMarkup(createElement(I18nProvider, { i18n: setupI18n({ locale: "de", messages: { de: {} } }) }, createElement(RouterProvider, { router })));
};

describe("the form that stores a test login", () => {
    it("asks for the assurance in a required checkbox that is not ticked", async () => {
        const html = await render();
        const box = html.match(/<input[^>]*type="checkbox"[^>]*>/)?.[0] ?? "";

        expect(html).toContain(ASSURANCE);
        expect(box).toContain("required");
        expect(box).not.toContain("checked");
    });
});
