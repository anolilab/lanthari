/**
 * The switches of the site, as the root route's loader reads them once per visit. Two decide which public sections exist: whether the MCP server is
 * on (and with it the agent pages) and whether the topic pages are linked and indexed (`TOPIC_PAGES_INDEXED`). Two more say whether the paid plans
 * can be bought (`PAID_PLANS_ENABLED`) and whether the referral programme runs (`REFERRALS_ENABLED`). Client-safe: the Worker
 * variables are read in `read-site-flags.ts`, and every surface reads the result from the root match.
 */
import { rootRouteId } from "@tanstack/react-router";

export interface AgentAccess {
    enabled: boolean;
    /** The origin the tokens are bound to, without a trailing slash; empty while the pages are off. */
    origin: string;
}

export const AGENTS_OFF: AgentAccess = { enabled: false, origin: "" };

export interface SiteFlags {
    agentAccess: AgentAccess;
    paidPlansOnSale: boolean;
    /** Whether the referral programme is on (`REFERRALS_ENABLED`): the link, its settings page, the code in the sign-up link and the privacy section about it. The admin's partner list is not behind it. */
    referralsEnabled: boolean;
    topicPagesIndexed: boolean;
}

/** The switches a public section can be behind; `paidPlansOnSale` and `referralsEnabled` hide no section. */
export type SectionFlags = Pick<SiteFlags, "agentAccess" | "topicPagesIndexed">;

/** The switch a public section is behind: the MCP server for the agent pages, `TOPIC_PAGES_INDEXED` for the topic pages. */
export type SiteFlag = "agents" | "topics";

export const flagOn = (flags: SectionFlags, flag: SiteFlag): boolean => (flag === "agents" ? flags.agentAccess.enabled : flags.topicPagesIndexed);

/** What a root loader returned, with a switch the loader did not read counting as off: a component rendered alone shows and links nothing of the sections behind them. */
export const siteFlagsOfLoaderData = (data: unknown): SiteFlags => {
    const read = data as Partial<SiteFlags> | undefined;

    return { agentAccess: read?.agentAccess ?? AGENTS_OFF, paidPlansOnSale: read?.paidPlansOnSale ?? false, referralsEnabled: read?.referralsEnabled ?? false, topicPagesIndexed: read?.topicPagesIndexed ?? false };
};

/** The switches as the root match of `matches` holds them, for a route's `head`, which gets every match of the page. */
export const siteFlagsOfMatches = (matches: ReadonlyArray<{ loaderData?: unknown; routeId: string }>): SiteFlags =>
    siteFlagsOfLoaderData(matches.find((match) => match.routeId === rootRouteId)?.loaderData);
