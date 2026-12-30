import type { I18n } from "@lingui/core";
import { useLingui } from "@lingui/react/macro";
import { notFound } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { PublicFrame } from "~/components/landing/public-frame";
import { fetchSiteFlags } from "~/functions/site-flags";
import { usePaidPlansOnSale } from "~/hooks/use-paid-plans";
import type { AgentPage } from "~/lib/agents/entries";
import type { BlogLocale } from "~/lib/blog/posts";
import { activateLocale } from "~/lib/intl/client";
import type { AgentAccess } from "~/lib/site-flags";

import { agentPage } from "./agent-content";
import { apiPage } from "./api-content";
import { ContentPage } from "./agent-view";

/** The pages describe the MCP server, so with it off they do not exist: a 404, like `/mcp` itself. */
export const gateAgentPage = (access: AgentAccess): { origin: string } => {
    if (!access.enabled) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- TanStack Router's documented way to answer 404
        throw notFound();
    }

    return { origin: access.origin };
};

/** The loader of the four page routes. */
export const loadAgentPage = async (i18n: I18n, locale: BlogLocale): Promise<{ origin: string }> => {
    await activateLocale(i18n, locale);

    return gateAgentPage((await fetchSiteFlags()).agentAccess);
};

export function AgentRoute({ locale, origin, page }: { locale: BlogLocale; origin: string; page: AgentPage }): ReactNode {
    const { i18n } = useLingui();
    const content = (page === "api" ? apiPage : agentPage)({ i18n, locale, origin, paidPlansOnSale: usePaidPlansOnSale() });

    return (
        <PublicFrame>
            <ContentPage content={content} />
        </PublicFrame>
    );
}
