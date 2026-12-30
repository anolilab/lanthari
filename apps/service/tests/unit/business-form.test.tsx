import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/auth-client", () => ({
    authClient: {
        organization: { create: async () => ({ data: undefined, error: { message: "x" } }) },
        useActiveOrganization: () => ({ data: undefined }),
        useListOrganizations: () => ({ data: [] }),
        useSession: () => ({ data: { session: { id: "s" }, user: { id: "u" } }, error: null, isPending: false }),
    },
}));
vi.mock("../../lunora/auth-ui/client", () => ({ authClient: {} }));
vi.mock("../../lunora/auth-ui/react", () => ({
    AuthUIProvider: ({ children }: { children: unknown }) => children,
    AuthView: ({ signUpNotice, view }: { signUpNotice?: unknown; view: string }) => createElement("div", { "data-auth-view": view }, signUpNotice as never, createElement("button", { type: "submit" }, "Registrieren")),
    Captcha: () => null,
}));
vi.mock("~/hooks/use-posthog", () => ({ usePostHog: () => ({ capture: () => undefined }) }));
vi.mock("~/components/app/gate", () => ({ Gate: ({ children }: { children: unknown }) => createElement("div", null, children as never), GateBody: ({ children }: { children: unknown }) => createElement("div", null, children as never) }));

const i18n = setupI18n({ locale: "de", messages: { de: {} } });

const page = async (path: string, load: () => Promise<{ component: unknown }>): Promise<string> => {
    const component = await load();
    const root = createRootRoute();
    const route = createRoute({ component: component.component as never, getParentRoute: () => root, path: path.split("?")[0] ?? path });
    const terms = ["/terms", "/scanning-terms", "/privacy", "/dpa", "/settings/data"].map((to) => createRoute({ component: () => null, getParentRoute: () => root, path: to }));
    const router = createRouter({ history: createMemoryHistory({ initialEntries: [path] }), routeTree: root.addChildren([route, ...terms]) });

    await router.load();

    return renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(I18nProvider, { i18n }, createElement(RouterProvider, { router }))));
};

const CONFIRMATION =
    "Ich lege diese Organisation für mein Unternehmen oder meine selbstständige berufliche Tätigkeit an und handle dabei als Unternehmer im Sinne des § 14 BGB, nicht als Verbraucher.";

describe("the organisation form", () => {
    const render = async () => page("/organizations", async () => ({ component: (await import("../../src/components/app/organizations-page")).OrganizationsPage }));

    it("asks for the business confirmation in a required checkbox that is not ticked", async () => {
        const html = await render();
        const box = html.match(/<input[^>]*type="checkbox"[^>]*>/)?.[0] ?? "";

        expect(html).toContain(CONFIRMATION);
        expect(box).toContain("required");
        expect(box).not.toContain("checked");
    });

    it("asks for the company name in a required field", async () => {
        const html = await render();
        const field = html.match(/Firma \/ Name des Unternehmens<input[^>]*>/)?.[0] ?? "";

        expect(field).toContain("required");
    });

    it("keeps the button off until both are given", async () => {
        expect(await render()).toMatch(/<button[^>]*disabled[^>]*type="submit"|<button[^>]*type="submit"[^>]*disabled/);
    });

    it("no longer invites private use", async () => {
        const html = await render();

        expect(html).toContain("Lege die Organisation für dein Unternehmen oder deine Agentur an. Danach fügst du die erste Website hinzu.");
        expect(html).not.toContain("für dich oder für deine Agentur");
        expect(html).not.toContain("für dich oder deine Agentur");
    });
});

describe("the notice on the organisation form", () => {
    it("puts the terms notice, with its three links, directly above the button that creates the organisation", async () => {
        const html = await page("/organizations", async () => ({ component: (await import("../../src/components/app/organizations-page")).OrganizationsPage }));
        const notice = html.indexOf("Mit dem Anlegen gelten die");

        expect(notice).toBeGreaterThan(-1);
        expect(notice).toBeLessThan(html.indexOf("Organisation anlegen</button>"));
        expect(html).toMatch(/data-create-notice[^>]*>(?:(?!<\/p>)[\s\S])*<\/p><button[^>]*type="submit"/);
        expect(html).toMatch(/href="\/terms"[^>]*>Nutzungsbedingungen<\/a>/);
        expect(html).toMatch(/href="\/scanning-terms"[^>]*>Prüfbedingungen<\/a>/);
        expect(html).toMatch(/href="\/dpa"[^>]*>Vertrag über die Auftragsverarbeitung<\/a>/);
    });
});

describe("the notice when an organisation is deleted", () => {
    it("says that deleting is final and that backups keep copies for 30 days, and links to the export in the settings", async () => {
        const html = await page("/organizations", async () => {
            const { DeleteNotice } = await import("../../src/components/app/organization-picker");

            return { component: () => createElement(DeleteNotice, { organizationId: "org_9" }) };
        });

        expect(html).toContain("Das Löschen ist endgültig und sofort. Sicherungen enthalten Kopien noch bis zu 30 Tage. Lade deine Daten vorher herunter.");
        expect(html).toMatch(/href="\/settings\/data#export"[^>]*>Meine Eingaben exportieren<\/a>/);
    });
});

describe("the sign-up page", () => {
    it("puts the terms notice, with its three links, directly above the sign-up button", async () => {
        const html = await page("/auth/sign-up", async () => ({ component: (await import("../../src/routes/auth.$view")).Route.options.component }));
        const notice = html.indexOf("Mit der Registrierung akzeptierst du die");

        expect(notice).toBeGreaterThan(-1);
        expect(notice).toBeLessThan(html.indexOf("Registrieren"));
        expect(html).toMatch(/href="\/terms"[^>]*>Nutzungsbedingungen<\/a>/);
        expect(html).toMatch(/href="\/scanning-terms"[^>]*>Prüfbedingungen<\/a>/);
        expect(html).toMatch(/href="\/privacy"[^>]*>Datenschutzerklärung<\/a>/);
        expect(html).not.toContain("Es gelten die");
    });
});
