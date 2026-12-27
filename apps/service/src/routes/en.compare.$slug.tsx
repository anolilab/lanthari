import { createFileRoute } from "@tanstack/react-router";

import { comparisonHead } from "~/components/comparison/comparison-head";
import { ComparisonPageRoute, loadComparison } from "~/components/comparison/comparison-route";

export const Route = createFileRoute("/en/compare/$slug")({
    loader: async ({ context, params }) => loadComparison(context.i18n, "en", params.slug),
    head: ({ loaderData }) => comparisonHead(loaderData),
    component: EnglishComparison,
});

function EnglishComparison() {
    const { page } = Route.useLoaderData();

    return <ComparisonPageRoute page={page} />;
}
