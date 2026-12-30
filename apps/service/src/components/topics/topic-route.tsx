import type { I18n } from "@lingui/core";
import { notFound } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { PublicFrame } from "~/components/landing/public-frame";
import { fetchBlogList } from "~/functions/blog";
import type { BlogLocale } from "~/lib/blog/posts";
import { activateLocale } from "~/lib/intl/client";
import type { TopicId } from "~/lib/topics/entries";
import { topicIdOfSlug } from "~/lib/topics/entries";

import { TopicIndex } from "./topic-index";
import type { TopicPost } from "./topic-page";
import { TopicPage } from "./topic-page";
import { TOPICS } from "./topics";

export const loadTopicIndex = async (i18n: I18n, locale: BlogLocale): Promise<void> => activateLocale(i18n, locale);

/** The loader of both page routes. A slug that belongs to no topic in this language is a 404: the two languages are different addresses, with no fallback. */
export const loadTopic = async (i18n: I18n, locale: BlogLocale, slug: string): Promise<{ id: TopicId; posts: TopicPost[] }> => {
    await activateLocale(i18n, locale);

    const id = topicIdOfSlug(locale, slug);

    if (id === undefined) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- TanStack Router's documented way to answer 404
        throw notFound();
    }

    const articles = await fetchBlogList({ data: locale });
    // The topic's own order; an article that no longer exists is left out.
    const posts = TOPICS[id].posts.flatMap((slug_) => {
        const article = articles.find((entry) => entry.slug === slug_);

        return article === undefined ? [] : [{ slug: article.slug, title: article.title }];
    });

    return { id, posts };
};

export function TopicIndexRoute({ locale }: { locale: BlogLocale }): ReactNode {
    return (
        <PublicFrame>
            <TopicIndex locale={locale} />
        </PublicFrame>
    );
}

export function TopicPageRoute({ id, locale, posts }: { id: TopicId; locale: BlogLocale; posts: TopicPost[] }): ReactNode {
    return (
        <PublicFrame>
            <TopicPage locale={locale} posts={posts} topic={TOPICS[id]} />
        </PublicFrame>
    );
}
