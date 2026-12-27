import { createFileRoute } from "@tanstack/react-router";

import { RulesetChangesPage } from "~/components/pages/ruleset-changes-page";
import { publicPageHead } from "~/components/pages/page-heads";
import { activateLocale } from "~/lib/intl/client";

export const Route = createFileRoute("/ruleset-changes")({
    loader: async ({ context }) => activateLocale(context.i18n, "de"),
    head: ({ match }) => publicPageHead(match.context.i18n, "de", "ruleset-changes"),
    component: RulesetChangesPage,
});
