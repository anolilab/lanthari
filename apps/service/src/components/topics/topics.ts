import { WCAG_COVERAGE } from "~/content/rule-counts";
import type { TopicId } from "~/lib/topics/entries";
import { TOPIC_IDS } from "~/lib/topics/entries";

import { accessibility } from "./data/accessibility";
import { cookieBanner } from "./data/cookie-banner";
import { legalPages } from "./data/legal-pages";
import { search } from "./data/search";
import { shop } from "./data/shop";
import { technical } from "./data/technical";
import type { Topic, TopicContext } from "./types";

/** Every topic by id. A new topic is a new data file here and a new id in `TOPIC_IDS`. */
export const TOPICS: Record<TopicId, Topic> = {
    accessibility,
    "cookie-banner": cookieBanner,
    "legal-pages": legalPages,
    search,
    shop,
    technical,
};

/** The topics in the order of the menu and the index. */
export const TOPIC_LIST: readonly Topic[] = TOPIC_IDS.map((id) => TOPICS[id]);

/** What a topic reads its own numbers from, unless a test hands in others. */
export const DEFAULT_CONTEXT: TopicContext = { coverage: WCAG_COVERAGE };
