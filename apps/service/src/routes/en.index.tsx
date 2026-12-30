import { createFileRoute } from "@tanstack/react-router";

import { LandingPage } from "~/components/pages/landing-page";
import { landingHead } from "~/components/pages/page-heads";
import { loadLanding } from "~/components/pages/landing-loader";
import { siteFlagsOfMatches } from "~/lib/site-flags";

export const Route = createFileRoute("/en/")({
    loader: async ({ context }) => loadLanding(context.i18n, "en"),
    head: ({ match, matches }) => landingHead(match.context.i18n, "en", siteFlagsOfMatches(matches).paidPlansOnSale),
    component: EnglishLanding,
});

function EnglishLanding() {
    const { posts } = Route.useLoaderData();

    return <LandingPage posts={posts} />;
}
