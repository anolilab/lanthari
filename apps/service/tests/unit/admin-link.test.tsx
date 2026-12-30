/** The way to `/admin` in the app's sidebar: only for a platform admin. The server checks the role on its own. */
import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { AppSidebar } from "../../src/components/app/app-sidebar";
import { MeProvider } from "../../src/components/app/me-context";
import { SidebarProvider } from "../../src/components/ui/sidebar";
import { isPlatformAdmin } from "../../src/lib/platform-admin";

let user: unknown;

vi.mock("../../src/auth-client", () => ({
    authClient: { useActiveOrganization: () => ({ data: null }), useListOrganizations: () => ({ data: [] }), useSession: () => ({ data: { user } }) },
}));
vi.mock("../../src/components/app/org-data", () => ({ useOrgData: () => ({ plan: { id: "free", name: "Free" }, ready: true, seats: 1, sites: [] }) }));

const i18n = setupI18n({ locale: "de", messages: { de: {} } });

const render = async (role: unknown): Promise<string> => {
    user = { role };

    const me = { name: "Ada", organizationId: "org_1", orgRole: "owner", userId: "u1" };
    const sidebar = createElement(SidebarProvider, null, createElement(AppSidebar, { organizationName: "Muster", userEmail: undefined, userName: "Ada" }));
    const router = createRouter({ history: createMemoryHistory({ initialEntries: ["/"] }), routeTree: createRootRoute({ component: () => createElement(MeProvider, { value: me }, sidebar) }) });

    await router.load();

    return renderToStaticMarkup(createElement(I18nProvider, { i18n }, createElement(RouterProvider, { router })));
};

describe("the link to the platform administration", () => {
    it("is in the sidebar of a platform admin", async () => {
        expect(await render("admin")).toContain('href="/admin"');
    });

    it("is not there for anyone else, an organisation's owner included", async () => {
        const html = await render("user");

        expect(html).toContain('href="/dashboard"');
        expect(html).not.toContain('href="/admin"');
    });

    it("reads a joined role and takes no other role for it", () => {
        expect(isPlatformAdmin({ role: "user, admin" })).toBe(true);

        for (const other of [null, undefined, {}, { role: null }, { role: "administrator" }, { role: "owner" }]) {
            expect(isPlatformAdmin(other)).toBe(false);
        }
    });
});
