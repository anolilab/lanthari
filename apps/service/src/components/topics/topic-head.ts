import type { I18n } from "@lingui/core";

import { SERVICE_NAME } from "~/brand";
import type { BlogLocale } from "~/lib/blog/posts";
import { alternateLinks, canonicalLink, jsonLdScript, pageMeta } from "~/lib/seo";
import type { TopicId } from "~/lib/topics/entries";
import { topicPath } from "~/lib/topics/entries";

import { faqPageJsonLd } from "../landing/faq-data";

import { TOPICS_HEAD_TITLE, TOPICS_INTRO } from "./topic-index";
import { DEFAULT_CONTEXT, TOPICS } from "./topics";
import type { TopicContext } from "./types";

const bothLanguages = (id?: TopicId): { de: string; en: string } => ({ de: topicPath("de", id), en: topicPath("en", id) });

/** The `FAQPage` structured data of a topic: the same questions and answers as the page shows. */
export const topicFaqJsonLd = (i18n: I18n, id: TopicId, context: TopicContext = DEFAULT_CONTEXT): Record<string, unknown> => faqPageJsonLd(i18n, TOPICS[id].faq(context));

/**
 * The head of a topic page: title and description of the topic, canonical, both languages and `x-default`, share tags and the FAQ data.
 * Without `indexed` the page carries `noindex` (the switch `TOPIC_PAGES_INDEXED` is off); canonical and the language links stay.
 */
export const topicHead = ({ context = DEFAULT_CONTEXT, i18n, id, indexed = false, locale }: { context?: TopicContext; i18n: I18n; id: TopicId; indexed?: boolean; locale: BlogLocale }) => {
    const topic = TOPICS[id];
    const path = topicPath(locale, id);

    return {
        links: [canonicalLink(path), ...alternateLinks(bothLanguages(id))],
        meta: pageMeta({ description: i18n._(topic.headDescription), locale, noindex: !indexed, path, title: `${i18n._(topic.headTitle)} | ${SERVICE_NAME}` }),
        scripts: [jsonLdScript(topicFaqJsonLd(i18n, id, context))],
    };
};

/** The head of the index of all topics; `noindex` unless `indexed`, as for a topic page. */
export const topicIndexHead = ({ i18n, indexed = false, locale }: { i18n: I18n; indexed?: boolean; locale: BlogLocale }) => ({
    links: [canonicalLink(topicPath(locale)), ...alternateLinks(bothLanguages())],
    meta: pageMeta({ description: i18n._(TOPICS_INTRO), locale, noindex: !indexed, path: topicPath(locale), title: `${i18n._(TOPICS_HEAD_TITLE)} | ${SERVICE_NAME}` }),
});
