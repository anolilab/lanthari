import { createFileRoute } from "@tanstack/react-router";

import { topicIndexHead } from "~/components/topics/topic-head";
import { loadTopicIndex, TopicIndexRoute } from "~/components/topics/topic-route";
import { siteFlagsOfMatches } from "~/lib/site-flags";

export const Route = createFileRoute("/en/checks/")({
    loader: async ({ context }) => loadTopicIndex(context.i18n, "en"),
    head: ({ match, matches }) => topicIndexHead({ i18n: match.context.i18n, indexed: siteFlagsOfMatches(matches).topicPagesIndexed, locale: "en" }),
    component: EnglishIndex,
});

function EnglishIndex() {
    return <TopicIndexRoute locale="en" />;
}
