import type { I18n } from "@lingui/core";
import { setupI18n } from "@lingui/core";
import { QueryClient } from "@tanstack/react-query";
import { createRouter as createTanStackRouter } from "@tanstack/react-router";
import { getGlobalStartContext } from "@tanstack/react-start";

import { routerWithLingui } from "./lib/intl/router-plugin";
import { routeTree } from "./routeTree.gen";

/**
 * Router factory — exported as `getRouter` (the TanStack Start v1.168+ convention).
 * TanStack Start's build tooling (`#tanstack-router-entry` / hydrateStart.js)
 * expects this exact export name. Called on both the client and the server entry.
 */
export const getRouter = () => {
    // The server's request middleware (`src/start.ts`) built this request's `I18n`; the browser has none yet, and
    // `routerWithLingui` fills a fresh one from the locale the server rendered in.
    const i18n: I18n = getGlobalStartContext()?.i18n ?? setupI18n();
    const queryClient = new QueryClient({
        defaultOptions: {
            queries: {
                // Lunora pushes data over WS, so a long stale time keeps
                // TanStack Query from racing the live subscription.
                staleTime: Number.POSITIVE_INFINITY,
            },
        },
    });

    const router = createTanStackRouter({
        routeTree,
        context: { i18n, queryClient },
        defaultPreload: "intent",
    });

    return routerWithLingui(router, i18n);
};

declare module "@tanstack/react-router" {
    interface Register {
        router: ReturnType<typeof getRouter>;
    }
}
