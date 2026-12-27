import { setupI18n } from "@lingui/core";
import { createMemoryHistory, createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { topicIndexHead } from "../../src/components/topics/topic-head";
import { AGENTS_OFF, flagOn, siteFlagsOfLoaderData, siteFlagsOfMatches } from "../../src/lib/site-flags";

const i18n = setupI18n({ locale: "de", messages: { de: {} } });
const ON = { enabled: true, origin: "https://app.example" };

describe("the site flags", () => {
    it("count a switch the root loader did not read as off", () => {
        expect(siteFlagsOfLoaderData(undefined)).toStrictEqual({ agentAccess: AGENTS_OFF, paidPlansOnSale: false, referralsEnabled: false, topicPagesIndexed: false });
        expect(siteFlagsOfLoaderData({ agentAccess: ON })).toStrictEqual({ agentAccess: ON, paidPlansOnSale: false, referralsEnabled: false, topicPagesIndexed: false });
        expect(siteFlagsOfLoaderData({ topicPagesIndexed: true })).toStrictEqual({ agentAccess: AGENTS_OFF, paidPlansOnSale: false, referralsEnabled: false, topicPagesIndexed: true });
        expect(siteFlagsOfLoaderData({ paidPlansOnSale: true }).paidPlansOnSale).toBe(true);
        expect(siteFlagsOfLoaderData({ referralsEnabled: true }).referralsEnabled).toBe(true);
    });

    it("name the switch of each section", () => {
        expect(flagOn({ agentAccess: ON, topicPagesIndexed: false }, "agents")).toBe(true);
        expect(flagOn({ agentAccess: ON, topicPagesIndexed: false }, "topics")).toBe(false);
        expect(flagOn({ agentAccess: AGENTS_OFF, topicPagesIndexed: true }, "topics")).toBe(true);
    });

    it("are found in the root match among the matches of a page, and off without one", () => {
        expect(siteFlagsOfMatches([{ loaderData: { topicPagesIndexed: true }, routeId: "__root__" }, { loaderData: { topicPagesIndexed: false }, routeId: "/x" }]).topicPagesIndexed).toBe(true);
        expect(siteFlagsOfMatches([{ loaderData: { topicPagesIndexed: true }, routeId: "/x" }]).topicPagesIndexed).toBe(false);
    });

    // The topic routes read the switch for their `noindex` in `head`, which is what the root loader read, not a fetch of their own: prove the router runs
    // `head` after the root's loader finished, on a direct load and on a second navigation. Without a DOM the router takes its server path, the one that
    // writes the head of a first request; the browser's own loader needs a DOM and is not run here.
    for (const indexed of [false, true]) {
        const robotsOf = async (initial: string, then?: string): Promise<string | undefined> => {
            const root = createRootRoute({ loader: () => ({ agentAccess: AGENTS_OFF, topicPagesIndexed: indexed }), staleTime: Number.POSITIVE_INFINITY });
            const child = createRoute({
                getParentRoute: () => root,
                head: ({ matches }) => topicIndexHead({ i18n, indexed: siteFlagsOfMatches(matches).topicPagesIndexed, locale: "de" }),
                path: "/pruefen",
            });
            const other = createRoute({ getParentRoute: () => root, path: "/other" });
            const router = createRouter({ history: createMemoryHistory({ initialEntries: [initial] }), routeTree: root.addChildren([child, other]) });

            await router.load();

            if (then !== undefined) {
                router.history.push(then);
                await router.load();
            }

            expect(router.state.location.pathname).toBe(then ?? initial);

            return router.state.matches.flatMap((match) => match.meta ?? []).find((entry) => entry?.["name"] === "robots")?.["content"] as string | undefined;
        };

        it(`reach a child's head through the root loader on a direct load, with the switch ${indexed ? "on" : "off"}`, async () => {
            expect(await robotsOf("/pruefen")).toBe(indexed ? undefined : "noindex, follow");
        });

        it(`reach a child's head through the root loader on a second navigation, with the switch ${indexed ? "on" : "off"}`, async () => {
            expect(await robotsOf("/other", "/pruefen")).toBe(indexed ? undefined : "noindex, follow");
        });
    }
});
