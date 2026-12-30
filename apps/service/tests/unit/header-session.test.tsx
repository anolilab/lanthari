/** The public header: the way in for a visitor, the way to the dashboard for someone who is signed in. */
import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { SiteHeader } from "../../src/components/landing/landing-chrome";

let session: unknown;

vi.mock("../../src/auth-client", () => ({ authClient: { useSession: () => ({ data: session }) } }));
// The sheet mounts its content once opened; here it stands in place.
vi.mock("../../src/components/ui/sheet", async () => {
    const { cloneElement, createElement: h } = await import("react");
    const Part = ({ children, render }: { children?: unknown; render?: React.ReactElement }) => (render === undefined ? h("div", null, children as never) : cloneElement(render, {}, children as never));

    return { Sheet: Part, SheetClose: Part, SheetContent: Part, SheetDescription: Part, SheetTitle: Part, SheetTrigger: Part };
});

const i18n = setupI18n({ locale: "de", messages: { de: {} } });

const linksOf = async (data: unknown): Promise<string[]> => {
    session = data;

    const router = createRouter({ history: createMemoryHistory({ initialEntries: ["/"] }), routeTree: createRootRoute({ component: SiteHeader }) });

    await router.load();

    const html = renderToStaticMarkup(createElement(I18nProvider, { i18n }, createElement(RouterProvider, { router })));

    return [...html.matchAll(/href="([^"]*)"/gu)].map(([, href]) => href as string).filter((href) => href.startsWith("/auth/") || href === "/dashboard");
};

describe("the public header and its menu", () => {
    it("offer sign-in and sign-up to a visitor, also while the session is still being read", async () => {
        for (const data of [null, undefined]) {
            expect(await linksOf(data)).toEqual(["/auth/sign-in", "/auth/sign-up", "/auth/sign-in", "/auth/sign-up"]);
        }
    });

    it("lead someone who is signed in to the dashboard instead", async () => {
        expect(await linksOf({ session: { id: "s" }, user: { id: "u" } })).toEqual(["/dashboard", "/dashboard", "/dashboard"]);
    });
});
