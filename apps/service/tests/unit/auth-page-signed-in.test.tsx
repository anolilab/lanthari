import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

let session: { data: unknown; isPending: boolean } = { data: null, isPending: false };

vi.mock("../../src/auth-client", () => ({ authClient: { useSession: () => session } }));
vi.mock("../../lunora/auth-ui/client", () => ({ authClient: {} }));
vi.mock("../../lunora/auth-ui/react", () => ({
    AuthUIProvider: ({ children }: { children: unknown }) => children,
    AuthView: ({ view }: { view: string }) => createElement("div", { "data-auth-view": view }),
    Captcha: () => null,
}));
vi.mock("~/hooks/use-posthog", () => ({ usePostHog: () => ({ capture: () => undefined }) }));
vi.mock("~/components/app/organizations-page", () => ({ OrganizationsPage: () => createElement("div", { "data-organizations": true }) }));
vi.mock("~/components/app/gate", () => ({ Gate: ({ children }: { children: unknown }) => createElement("div", { "data-gate": true }, children as never) }));

const i18n = setupI18n({ locale: "de", messages: { de: {} } });
const signedIn = { data: { session: { id: "s" }, user: { id: "u" } }, isPending: false };

const render = async (view: string, query = ""): Promise<string> => {
    const { Route } = await import("../../src/routes/auth.$view");
    const root = createRootRoute();
    const auth = createRoute({ component: Route.options.component as never, getParentRoute: () => root, path: "/auth/$view" });
    const router = createRouter({ history: createMemoryHistory({ initialEntries: [`/auth/${view}${query}`] }), routeTree: root.addChildren([auth]) });

    await router.load();

    return renderToStaticMarkup(createElement(I18nProvider, { i18n }, createElement(RouterProvider, { router })));
};

describe("the sign-in and sign-up pages for a person who arrives signed in", () => {
    it("shows no form: it is on its way to the dashboard", async () => {
        session = signedIn;
        const html = await render("sign-in");

        expect(html).toContain('aria-busy="true"');
        expect(html).not.toContain("data-auth-view");
    });

    it("does the same on the sign-up page", async () => {
        session = signedIn;

        expect(await render("sign-up")).toContain('aria-busy="true"');
    });

    it("shows the form to a person with no session", async () => {
        session = { data: null, isPending: false };
        const html = await render("sign-in");

        expect(html).toContain('data-auth-view="sign-in"');
        expect(html).not.toContain('aria-busy="true"');
    });

    it("waits while the session is still being read, and shows the form meanwhile", async () => {
        session = { data: null, isPending: true };

        expect(await render("sign-in")).toContain('data-auth-view="sign-in"');
    });

    it("leaves the other auth pages alone", async () => {
        session = signedIn;

        expect(await render("forgot-password")).toContain('data-auth-view="forgot-password"'); // secret-scanner:allow -- a rendered view name, no credential.
        expect(await render("sign-out")).toContain('data-auth-view="sign-out"');
    });

    it("keeps the person on the page when the app's own redirect says the server refused the session", async () => {
        session = signedIn;

        expect(await render("sign-in", "?reason=refused&redirectTo=%2Fdashboard")).toContain('data-auth-view="sign-in"');
    });
});
