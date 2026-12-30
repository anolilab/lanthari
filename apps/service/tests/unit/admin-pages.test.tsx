/** The platform administration: its areas in the sidebar, calm lists, and what a row's details need from the server. */
import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AdminFrame } from "../../src/components/admin/admin-frame";
import { AdminOrganizations } from "../../src/components/admin/admin-organizations";
import { euro } from "../../src/lib/intl/messages";

const queries: { args: unknown }[] = [];
let organizations: { id: string }[] = [];
let rows = 0;

vi.mock("@lunora/react", () => ({
    useAction: () => ({ call: async () => undefined, pending: false }),
    useMutation: () => ({ mutate: async () => undefined, pending: false }),
    usePaginatedQuery: () => ({
        loadMore: () => undefined,
        results: Array.from({ length: rows }, (_, index) => ({ _id: `d${index}`, name: `Firma ${index}`, organizationId: `org_${index}`, plan: "free", seats: 1, slug: `firma-${index}`, updatedAt: 1 })),
        status: "Exhausted",
    }),
    useQuery: (_reference: unknown, args: unknown) => {
        queries.push({ args });

        return typeof args === "object" && args !== null && "organizationIds" in args ? [{ endsAt: Date.now() + 1e9, organizationId: "org_1", startsAt: 1 }] : undefined;
    },
}));
vi.mock("../../src/auth-client", () => ({ authClient: { useListOrganizations: () => ({ data: organizations }), useSession: () => ({ data: { user: { email: "a@example.de", name: "Ada" } } }) } }));

const i18n = setupI18n({ locale: "de", messages: { de: {} } });

const render = async (content: ReactNode, tab?: "organisationen"): Promise<string> => {
    const component = () => createElement(AdminFrame, { children: content, ...(tab === undefined ? {} : { tab }) });
    const router = createRouter({ history: createMemoryHistory({ initialEntries: ["/"] }), routeTree: createRootRoute({ component }) });

    await router.load();

    return renderToStaticMarkup(createElement(I18nProvider, { i18n }, createElement(RouterProvider, { router })));
};

beforeEach(() => {
    queries.length = 0;
    organizations = [];
    rows = 0;
});

describe("the administration's sidebar", () => {
    it("leads to the six areas and marks the open one", async () => {
        const html = await render("x", "organisationen");
        const current = /<a\b[^>]*aria-current="page"[^>]*>/u.exec(html)?.[0] ?? "";

        for (const area of ["Nutzer", "Organisationen", "Abos", "Partner", "Kostenlose Prüfung", "Kennzahlen"]) {
            expect(html).toContain(`<span>${area}</span>`);
        }

        expect(current).toContain("tab=organisationen");
        expect(html.match(/aria-current="page"/gu)).toHaveLength(1);
    });

    it("offers the way back to the app only to an admin who has an organisation", async () => {
        expect(await render("x")).not.toContain("Zurück zur App");
        organizations = [{ id: "org_1" }];
        expect(await render("x")).toContain("Zurück zur App");
    });
});

describe("the list of organisations", () => {
    it("reads the trials of 120 rows in three queries, one for each load, and no contact caps: a connection holds 32 live queries", async () => {
        rows = 120;

        const html = await render(createElement(AdminOrganizations, { onFailure: () => undefined }));
        const batches = queries.map((query) => (query.args as { organizationIds?: string[] }).organizationIds?.length).filter((length) => length !== undefined);

        expect(html.match(/id="admin-row-/gu)).toHaveLength(120);
        expect(batches).toEqual([50, 50, 20]);
        expect(html).toContain("Test bis");
    });

    it("holds no form field and no action in a row, only the button that opens its details", async () => {
        rows = 1;

        const body = /<tbody.*<\/tbody>/su.exec(await render(createElement(AdminOrganizations, { onFailure: () => undefined })))?.[0] ?? "";

        expect(body).not.toContain("<input");
        expect(body.match(/<button/gu)).toHaveLength(1);
        expect(body).toContain('aria-expanded="false"');
    });
});

describe("an amount in euros", () => {
    it("has both cents or none", () => {
        expect([2400, 960, 2499, 0].map((minor) => euro(i18n, minor).replaceAll("\u00A0", " "))).toEqual(["24 €", "9,60 €", "24,99 €", "0 €"]);
    });
});
