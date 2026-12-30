import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { AdminFrame } from "../../src/components/admin/admin-frame";
import { AccountMenu } from "../../src/components/app/app-sidebar";
import { ClientShell } from "../../src/components/app/client-shell";
import { ConsentManagerProvider } from "../../src/providers/consent-provider";

/**
 * The imprint and the privacy notice have to be reachable from every page of the signed-in app, as they are from the public footer: the
 * account menu of the app's sidebar, the foot of a client's view and the foot of the platform admin's frame each carry both as real links.
 */

vi.mock("../../src/auth-client", () => ({
    authClient: { $fetch: async () => ({}), signOut: async () => ({}), useListOrganizations: () => ({ data: [] }), useSession: () => ({ data: null }) },
}));

vi.mock("../../src/components/app/client-data", () => ({ useClientData: () => ({ branding: null, ended: false, ready: true, sites: [] }) }));

// The menu's popup only mounts once opened, which markup rendered on the server never is: the primitives render their content in place.
vi.mock("../../src/components/ui/dropdown-menu", async () => {
    const { cloneElement, createElement: h } = await import("react");
    const wrap = (tag: string) => (props: { children?: ReactNode; className?: string; render?: React.ReactElement }) =>
        props.render === undefined ? h(tag, { className: props.className }, props.children) : cloneElement(props.render, { className: props.className }, props.children);

    return {
        DropdownMenu: wrap("div"),
        DropdownMenuContent: wrap("div"),
        DropdownMenuGroup: wrap("div"),
        DropdownMenuItem: wrap("div"),
        DropdownMenuLabel: wrap("div"),
        DropdownMenuSeparator: wrap("hr"),
        DropdownMenuTrigger: wrap("button"),
    };
});

const i18n = setupI18n({ locale: "de", messages: { de: {} } });

const render = async (node: ReactNode): Promise<string> => {
    const root = createRootRoute({ component: () => node });
    const router = createRouter({
        history: createMemoryHistory({ initialEntries: ["/"] }),
        routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: "/" })]),
    });

    await router.load();

    return renderToString(createElement(I18nProvider, { i18n }, createElement(ConsentManagerProvider, undefined, createElement(QueryClientProvider, { client: new QueryClient() }, createElement(RouterProvider, { router })))));
};

/** The links of the markup, with their text: `[href, label]`. */
const linksOf = (html: string): [string, string][] =>
    [...html.matchAll(/<a\b[^>]*?href="([^"]*)"[^>]*>(.*?)<\/a>/gu)].map(([, href = "", label = ""]) => [href, label.replaceAll(/<[^>]*>|<!-- -->/gu, "")]);

describe("the imprint and the privacy notice inside the app", () => {
    it("are in the account menu next to the cookie settings", async () => {
        const html = await render(createElement(AccountMenu, { userEmail: "a@example.de", userName: "Ada" }));

        expect(linksOf(html)).toEqual(expect.arrayContaining([["/legal-notice", "Impressum"], ["/privacy", "Datenschutz"]]));
        expect(html).toContain("Cookie-Einstellungen");
    });

    it("open in a new tab from the account menu, so the page the member works on stays as it is", async () => {
        const html = await render(createElement(AccountMenu, { userEmail: "a@example.de", userName: "Ada" }));

        for (const path of ["/legal-notice", "/privacy"]) {
            const anchor = new RegExp(String.raw`<a\b[^>]*href="${path}"[^>]*>`, "u").exec(html)?.[0] ?? "";

            expect(anchor).toContain('target="_blank"');
            expect(anchor).toContain('rel="noopener"');
        }
    });

    it("are in the foot of a client's view", async () => {
        const html = await render(createElement(ClientShell, { organizationName: "Agentur" }, createElement("p", undefined, "x")));

        expect(linksOf(html)).toEqual(expect.arrayContaining([["/legal-notice", "Impressum"], ["/privacy", "Datenschutz"]]));
        // A client has no settings page: this is their way to delete the account.
        expect(html).toContain("Konto löschen</button>");
    });

    it("are in the foot of the platform admin's frame", async () => {
        const html = await render(createElement(AdminFrame, undefined, createElement("p", undefined, "x")));

        expect(linksOf(html)).toEqual(expect.arrayContaining([["/legal-notice", "Impressum"], ["/privacy", "Datenschutz"]]));
    });
});
