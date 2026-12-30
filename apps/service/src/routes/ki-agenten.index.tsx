import { createFileRoute } from "@tanstack/react-router";

import { agentHead } from "~/components/agents/agent-head";
import { AgentRoute, loadAgentPage } from "~/components/agents/agent-route";

export const Route = createFileRoute("/ki-agenten/")({
    loader: async ({ context }) => loadAgentPage(context.i18n, "de"),
    head: ({ loaderData, match }) => (loaderData === undefined ? {} : agentHead({ i18n: match.context.i18n, locale: "de", page: "agents" })),
    component: GermanAgents,
});

function GermanAgents() {
    const { origin } = Route.useLoaderData();

    return <AgentRoute locale="de" origin={origin} page="agents" />;
}
