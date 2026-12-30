import { createFileRoute } from "@tanstack/react-router";

import { integrationsHead, IntegrationsPage } from "~/components/integrations/integrations-page";
import { activateLocale } from "~/lib/intl/client";

export const Route = createFileRoute("/en/integrations")({
    loader: async ({ context }) => activateLocale(context.i18n, "en"),
    head: ({ match }) => integrationsHead(match.context.i18n, "en"),
    component: () => <IntegrationsPage locale="en" />,
});
