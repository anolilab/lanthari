import { createFileRoute } from "@tanstack/react-router";

import { PublicCheckPage } from "~/components/pages/check-page";
import { publicPageHead } from "~/components/pages/page-heads";
import { activateLocale } from "~/lib/intl/client";
import { checkSearch } from "~/lib/pages/check-search";

export const Route = createFileRoute("/check")({
    validateSearch: checkSearch,
    loader: async ({ context }) => activateLocale(context.i18n, "de"),
    head: ({ match }) => publicPageHead(match.context.i18n, "de", "check"),
    component: GermanCheck,
});

function GermanCheck() {
    const { address } = Route.useSearch();

    return <PublicCheckPage prefill={address} />;
}
