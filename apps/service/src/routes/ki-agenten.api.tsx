import { createFileRoute } from "@tanstack/react-router";

import { agentHead } from "~/components/agents/agent-head";
import { AgentRoute, loadAgentPage } from "~/components/agents/agent-route";

export const Route = createFileRoute("/ki-agenten/api")({
    loader: async ({ context }) => loadAgentPage(context.i18n, "de"),
    head: ({ loaderData, match }) => (loaderData === undefined ? {} : agentHead({ i18n: match.context.i18n, locale: "de", page: "api" })),
    component: GermanApi,
});

function GermanApi() {
    const { origin } = Route.useLoaderData();

    return <AgentRoute locale="de" origin={origin} page="api" />;
}
