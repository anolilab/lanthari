import { createFileRoute } from "@tanstack/react-router";

import { topicHead } from "~/components/topics/topic-head";
import { loadTopic, TopicPageRoute } from "~/components/topics/topic-route";
import { siteFlagsOfMatches } from "~/lib/site-flags";

export const Route = createFileRoute("/en/checks/$slug")({
    loader: async ({ context, params }) => loadTopic(context.i18n, "en", params.slug),
    head: ({ loaderData, match, matches }) =>
        loaderData === undefined ? {} : topicHead({ i18n: match.context.i18n, id: loaderData.id, indexed: siteFlagsOfMatches(matches).topicPagesIndexed, locale: "en" }),
    component: EnglishTopic,
});

function EnglishTopic() {
    const { id, posts } = Route.useLoaderData();

    return <TopicPageRoute id={id} locale="en" posts={posts} />;
}
