import type { I18n } from "@lingui/core";
import { useLingui } from "@lingui/react/macro";
import { LunoraProvider } from "@lunora/react";
import { LunoraClient } from "lunorash/client";
import { ConsentBanner, ConsentDialog } from "c15t/react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, HeadContent, lazyRouteComponent, Outlet, Scripts } from "@tanstack/react-router";
import { useState } from "react";

import "@fontsource-variable/inter";
import "@fontsource/zen-old-mincho/latin-400.css";
import "@fontsource/zen-old-mincho/latin-500.css";
import "@fontsource/zen-old-mincho/latin-700.css";

import { ImpersonationBanner } from "../../lunora/saas-ui/react";
import { SERVICE_NAME } from "../brand";
import { authClient } from "../auth-client";

import { fetchSiteFlags } from "~/functions/site-flags";
import { AnalyticsProvider } from "~/providers/analytics-provider";
import { ConsentManagerProvider } from "~/providers/consent-provider";
import "~/styles/globals.css";

interface RouterContext {
    i18n: I18n;
    queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
    // Whether the MCP server, and with it the agent pages, is on, whether the paid plans can be bought (`PAID_PLANS_ENABLED`), and whether the topic pages are linked (`TOPIC_PAGES_INDEXED`, the switch of their sitemap entries
    // and of their noindex). A deployment sets both once, so they are read once per visit; menus, footer and the heads of the topic pages read them from this match.
    loader: async () => fetchSiteFlags(),
    staleTime: Number.POSITIVE_INFINITY,
    head: () => ({
        meta: [{ charSet: "utf-8" }, { name: "viewport", content: "width=device-width, initial-scale=1" }, { title: SERVICE_NAME }],
    }),
    component: RootComponent,
    // Loaded when it is needed: the frame it sits in is no part of the other pages' first load.
    notFoundComponent: lazyRouteComponent(async () => import("~/components/app/not-found-page"), "NotFoundPage"),
});

// Lunora endpoint. `VITE_LUNORA_URL` wins so you can point at a deployed
// Worker; under `vite dev`, `vite.config.ts` defines it for the server render
// only (as the dev server's origin), because `lunora/server.ts` serves Lunora
// from this same worker. The browser — in dev and in a production build alike —
// uses its page origin, so a remote dev box or tunnel still reaches the app. The
// server-side literal is a last resort; `import.meta.env.SSR` is what keeps it
// out of the client bundle.
const lunoraUrl = (import.meta.env.VITE_LUNORA_URL as string | undefined) ?? (import.meta.env.SSR ? "http://localhost:5173" : globalThis.location.origin);

function RootComponent() {
    const { queryClient } = Route.useRouteContext();
    const { i18n } = useLingui();

    // Built per render tree, NOT at module scope: on the server a module-level
    // client is shared by every concurrent request, so one visitor's cached
    // results — and eventually their identity — leak into the next render.
    const [lunoraClient] = useState(() => new LunoraClient({ url: lunoraUrl }));

    return (
        <html lang={i18n.locale}>
            <head>
                <HeadContent />
            </head>
            <body>
                <ConsentManagerProvider>
                    <AnalyticsProvider>
                        <QueryClientProvider client={queryClient}>
                            <LunoraProvider client={lunoraClient}>
                                <Impersonation />
                                <Outlet />
                            </LunoraProvider>
                        </QueryClientProvider>
                    </AnalyticsProvider>
                    <ConsentBanner hideBranding />
                    <ConsentDialog hideBranding />
                </ConsentManagerProvider>
                <Scripts />
            </body>
        </html>
    );
}

/**
 * Whose session an admin is in, on every page — the admin screen itself refuses
 * the impersonated user, so it cannot hold the way back. A full load after the
 * swap, not a router navigation: every live query and cached result belongs to
 * the other user.
 */
function Impersonation() {
    const { data: session } = authClient.useSession();

    return (
        <ImpersonationBanner
            client={authClient.admin}
            onSessionChange={() => {
                globalThis.location.assign("/admin");
            }}
            session={session}
        />
    );
}
