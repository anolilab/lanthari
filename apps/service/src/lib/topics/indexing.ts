import { readEnv } from "../../../lunora/lib/env";

/** Whether the value of `TOPIC_PAGES_INDEXED` turns indexing on: only `1` does. Absent or anything else is off. */
export const isTopicPagesIndexed = (value: string | undefined): boolean => value === "1";

/**
 * Whether the topic pages are listed in the sitemap and open to search engines. The pages describe checks that need a browser; a deployment
 * sets `TOPIC_PAGES_INDEXED=1` once its production browser exists. Server side only: the Worker variable does not exist in the client.
 */
export const readTopicPagesIndexed = async (): Promise<boolean> => isTopicPagesIndexed(await readEnv({}, "TOPIC_PAGES_INDEXED"));
