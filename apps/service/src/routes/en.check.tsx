import { createFileRoute } from "@tanstack/react-router";

import { PublicCheckPage } from "~/components/pages/check-page";
import { publicPageHead } from "~/components/pages/page-heads";
import { activateLocale } from "~/lib/intl/client";
import { checkSearch } from "~/lib/pages/check-search";

export const Route = createFileRoute("/en/check")({
    validateSearch: checkSearch,
    loader: async ({ context }) => activateLocale(context.i18n, "en"),
    head: ({ match }) => publicPageHead(match.context.i18n, "en", "check"),
    component: EnglishCheck,
});

function EnglishCheck() {
    const { address } = Route.useSearch();

    return <PublicCheckPage prefill={address} />;
}
