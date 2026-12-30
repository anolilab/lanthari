import { createFileRoute } from "@tanstack/react-router";

import { agentHead } from "~/components/agents/agent-head";
import { AgentRoute, loadAgentPage } from "~/components/agents/agent-route";

export const Route = createFileRoute("/en/agents/api")({
    loader: async ({ context }) => loadAgentPage(context.i18n, "en"),
    head: ({ loaderData, match }) => (loaderData === undefined ? {} : agentHead({ i18n: match.context.i18n, locale: "en", page: "api" })),
    component: EnglishApi,
});

function EnglishApi() {
    const { origin } = Route.useLoaderData();

    return <AgentRoute locale="en" origin={origin} page="api" />;
}
