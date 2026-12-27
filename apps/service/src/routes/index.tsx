import { createFileRoute } from "@tanstack/react-router";

import { LandingPage } from "~/components/pages/landing-page";
import { landingHead } from "~/components/pages/page-heads";
import { loadLanding } from "~/components/pages/landing-loader";
import { siteFlagsOfMatches } from "~/lib/site-flags";

export const Route = createFileRoute("/")({
    loader: async ({ context }) => loadLanding(context.i18n, "de"),
    head: ({ match, matches }) => landingHead(match.context.i18n, "de", siteFlagsOfMatches(matches).paidPlansOnSale),
    component: GermanLanding,
});

function GermanLanding() {
    const { posts } = Route.useLoaderData();

    return <LandingPage posts={posts} />;
}
