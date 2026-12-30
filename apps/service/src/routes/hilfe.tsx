import { createFileRoute } from "@tanstack/react-router";

import { supportHead } from "~/components/support/support-content";
import { SupportPage } from "~/components/support/support-page";
import { activateLocale } from "~/lib/intl/client";

export const Route = createFileRoute("/hilfe")({
    loader: async ({ context }) => activateLocale(context.i18n, "de"),
    head: ({ match }) => supportHead(match.context.i18n, "de"),
    component: SupportPage,
});
