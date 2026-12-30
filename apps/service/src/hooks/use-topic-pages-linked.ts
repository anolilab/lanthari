import { useSiteFlags } from "~/hooks/use-site-flags";

/** Whether the topic pages are linked from the start page, the menus and the footer (`TOPIC_PAGES_INDEXED`). The pages stay reachable by address either way. */
export const useTopicPagesLinked = (): boolean => useSiteFlags().topicPagesIndexed;
