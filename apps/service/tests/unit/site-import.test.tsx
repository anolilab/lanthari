import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { I18nProvider } from "@lingui/react";
import { setupI18n } from "@lingui/core";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { MeProvider } from "../../src/components/app/me-context";
import { OpenProofs } from "../../src/components/app/open-proofs";
import { SiteImport } from "../../src/components/app/site-import";

const open = vi.hoisted(() => ({ rows: [] as unknown[] | undefined }));

vi.mock("@lunora/react", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@lunora/react")>()),
    useAction: () => ({ call: vi.fn(), pending: false }),
    useMutation: () => ({ mutate: vi.fn(), pending: false }),
    useQuery: () => open.rows,
}));
vi.mock("../../src/components/app/org-data", () => ({ useOrgData: () => ({ limits: { cadence: "weekly", sites: 3 }, plan: { name: "Pro" }, ready: true, sites: [] }) }));
vi.mock("../../src/hooks/use-posthog", () => ({ usePostHog: () => ({ capture: vi.fn() }) }));

const i18n = setupI18n({ locale: "de", messages: { de: {} } });

const render = async (node: ReactNode): Promise<string> => {
    const root = createRootRoute({ component: () => createElement(MeProvider, { value: { name: undefined, orgRole: "owner", organizationId: "org", userId: "u" } }, node) });
    const router = createRouter({ history: createMemoryHistory({ initialEntries: ["/"] }), routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: "/" })]) });

    await router.load();

    return renderToStaticMarkup(createElement(I18nProvider, { i18n }, createElement(RouterProvider, { router })));
};

describe("the page for a list of websites", () => {
    it("starts empty and without an error, with a labelled field for the list and one for the file", async () => {
        const html = await render(createElement(SiteImport));

        expect(html).toContain('for="list"');
        expect(html).toContain('for="file"');
        expect(html).not.toContain('aria-invalid="true"');
        expect(html).not.toContain('role="alert"');
    });
});

describe("the page of the open proofs", () => {
    const row = (host: string, state = "pending") => ({ host, name: host, siteId: host, state, token: `code-${host}` });

    it("lists each website with its own code and the address it goes to", async () => {
        open.rows = [row("a.de"), row("b.de", "lost")];

        const html = await render(createElement(OpenProofs));

        expect(html).toContain("https://a.de/.well-known/lanthari.txt");
        expect(html).toContain("code-a.de");
        expect(html).toContain("code-b.de");
        expect(html.match(/Der Nachweis ist nicht mehr da\./gu)).toHaveLength(1);
    });

    it("says that all are proven when none is left, and shows no code while it loads", async () => {
        open.rows = [];
        expect(await render(createElement(OpenProofs))).toContain("Alle Websites sind nachgewiesen.");
        open.rows = undefined;
        expect(await render(createElement(OpenProofs))).toContain('aria-busy="true"');
    });
});
