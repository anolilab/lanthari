import { createFileRoute } from "@tanstack/react-router";

import { comparisonIndexHead } from "~/components/comparison/comparison-head";
import { ComparisonIndexRoute, loadComparisonIndex } from "~/components/comparison/comparison-route";

export const Route = createFileRoute("/vergleich/")({
    loader: async ({ context }) => loadComparisonIndex(context.i18n, "de"),
    head: ({ loaderData, match }) => comparisonIndexHead({ entries: loaderData?.entries, i18n: match.context.i18n, locale: "de" }),
    component: GermanIndex,
});

function GermanIndex() {
    const { entries } = Route.useLoaderData();

    return <ComparisonIndexRoute entries={entries} locale="de" />;
}
