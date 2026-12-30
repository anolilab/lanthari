import { createFileRoute } from "@tanstack/react-router";

import { integrationsHead, IntegrationsPage } from "~/components/integrations/integrations-page";
import { activateLocale } from "~/lib/intl/client";

export const Route = createFileRoute("/integrationen")({
    loader: async ({ context }) => activateLocale(context.i18n, "de"),
    head: ({ match }) => integrationsHead(match.context.i18n, "de"),
    component: () => <IntegrationsPage locale="de" />,
});
