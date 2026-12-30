import { createFileRoute } from "@tanstack/react-router";

import { comparisonIndexHead } from "~/components/comparison/comparison-head";
import { ComparisonIndexRoute, loadComparisonIndex } from "~/components/comparison/comparison-route";

export const Route = createFileRoute("/en/compare/")({
    loader: async ({ context }) => loadComparisonIndex(context.i18n, "en"),
    head: ({ loaderData, match }) => comparisonIndexHead({ entries: loaderData?.entries, i18n: match.context.i18n, locale: "en" }),
    component: EnglishIndex,
});

function EnglishIndex() {
    const { entries } = Route.useLoaderData();

    return <ComparisonIndexRoute entries={entries} locale="en" />;
}
