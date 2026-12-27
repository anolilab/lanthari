import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: unknown[][] = [];
let session: { data: unknown; error: unknown; isPending: boolean } = { data: null, error: null, isPending: false };

vi.mock("@lunora/react", () => ({
    useQuery: (...args: unknown[]) => {
        calls.push(args);

        return undefined;
    },
}));

vi.mock("../../src/auth-client", () => ({
    authClient: {
        useActiveOrganization: () => ({ data: null }),
        useListOrganizations: () => ({ data: [] }),
        useSession: () => session,
    },
}));

const i18n = setupI18n({ locale: "de", messages: { de: {} } });

// The route pulls in the whole app shell: read once here, so the first test is not the one that waits for it.
const { Route } = await import("../../src/routes/_app");

const render = async (): Promise<string> => {
    const component = Route.options.component as () => unknown;
    const root = createRootRoute({ component: component as never });
    const router = createRouter({
        history: createMemoryHistory({ initialEntries: ["/"] }),
        routeTree: root.addChildren([createRoute({ component: () => null, getParentRoute: () => root, path: "/" })]),
    });

    await router.load();

    return renderToStaticMarkup(createElement(I18nProvider, { i18n }, createElement(RouterProvider, { router })));
};

describe("the signed-in layout's question, who is looking", () => {
    beforeEach(() => {
        calls.length = 0;
    });

    it("is not asked of a visitor without a session, so no socket is opened to be refused", async () => {
        session = { data: null, error: null, isPending: false };
        await render();

        expect(calls[0]?.[1]).toBe("skip");
    });

    it("waits for better-auth while the session is still being read", async () => {
        session = { data: null, error: null, isPending: true };
        await render();

        expect(calls[0]?.[1]).toBe("skip");
    });

    it("is asked once there is a session", async () => {
        session = { data: { session: { id: "s" }, user: { id: "u" } }, error: null, isPending: false };
        await render();

        expect(calls[0]?.[1]).toEqual({});
    });
});
