import { createFileRoute } from "@tanstack/react-router";

import { ExampleReportPage } from "~/components/pages/example-report-page";
import { publicPageHead } from "~/components/pages/page-heads";
import { activateLocale } from "~/lib/intl/client";

export const Route = createFileRoute("/en/example-report")({
    loader: async ({ context }) => activateLocale(context.i18n, "en"),
    head: ({ match }) => publicPageHead(match.context.i18n, "en", "example-report"),
    component: ExampleReportPage,
});
