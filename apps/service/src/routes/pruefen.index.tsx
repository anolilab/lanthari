import { createFileRoute } from "@tanstack/react-router";

import { topicIndexHead } from "~/components/topics/topic-head";
import { loadTopicIndex, TopicIndexRoute } from "~/components/topics/topic-route";
import { siteFlagsOfMatches } from "~/lib/site-flags";

export const Route = createFileRoute("/pruefen/")({
    loader: async ({ context }) => loadTopicIndex(context.i18n, "de"),
    head: ({ match, matches }) => topicIndexHead({ i18n: match.context.i18n, indexed: siteFlagsOfMatches(matches).topicPagesIndexed, locale: "de" }),
    component: GermanIndex,
});

function GermanIndex() {
    return <TopicIndexRoute locale="de" />;
}
