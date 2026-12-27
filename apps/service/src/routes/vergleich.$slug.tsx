import { createFileRoute } from "@tanstack/react-router";

import { comparisonHead } from "~/components/comparison/comparison-head";
import { ComparisonPageRoute, loadComparison } from "~/components/comparison/comparison-route";

export const Route = createFileRoute("/vergleich/$slug")({
    loader: async ({ context, params }) => loadComparison(context.i18n, "de", params.slug),
    head: ({ loaderData }) => comparisonHead(loaderData),
    component: GermanComparison,
});

function GermanComparison() {
    const { page } = Route.useLoaderData();

    return <ComparisonPageRoute page={page} />;
}
