/**
 * The AI crawler user-agent tokens the check reports on, each from the operator's own documentation page. A token is kept
 * only when that page names it; each entry carries the page and the day it was read.
 *
 * Left out because no first-party page confirms them as a robots.txt token: Bytespider (the operator publishes no page for it
 * that is reachable), OAI-AdsBot, ChatGPT-User and Perplexity-User (their pages name a user agent but show no robots.txt token,
 * and say robots.txt rules may not apply or are generally ignored for a fetch a person asked for), and the operators' ad and
 * share-preview fetchers, which are not AI crawlers.
 *
 * `robotsMayNotApply` marks a fetcher that visits a page because a person asked for it. The operator says robots.txt rules
 * may not apply to it, so "blocked" in a robots.txt is a request, not a guarantee.
 */

type AiCrawlerPurpose = "archive" | "search" | "training" | "user";

interface AiCrawler {
    operator: string;
    purpose: AiCrawlerPurpose;
    /** The day the source page was read, as YYYY-MM-DD. */
    readOn: string;
    robotsMayNotApply?: true;
    /** The operator's own documentation page that names the token. */
    source: string;
    /** The user-agent token as written in a robots.txt `User-agent` line. */
    token: string;
    /**
     * Only for a crawler the check visits under its name (`probe/ai-crawler-visit.server.ts`): the user-agent string the operator documents, the page that
     * gives it and the one that publishes the crawler's addresses, each with the day it was read. The operator says its version number may change.
     */
    visit?: { addressList: string; readOn: string; userAgent: string };
}

const READ_ON = "2026-12-06";
/** The day the user-agent strings and address lists of the crawlers the check visits were read. */
const VISIT_READ_ON = "2026-12-23";

const AI_CRAWLERS: ReadonlyArray<AiCrawler> = [
    { operator: "OpenAI", purpose: "training", readOn: READ_ON, source: "https://developers.openai.com/api/docs/bots", token: "GPTBot" },
    {
        operator: "OpenAI",
        purpose: "search",
        readOn: READ_ON,
        source: "https://developers.openai.com/api/docs/bots",
        token: "OAI-SearchBot",
        // The example string of https://developers.openai.com/api/docs/bots, read 2026-12-23 (the page says the version number may change); the page names the address list as well.
        visit: {
            addressList: "https://openai.com/searchbot.json",
            readOn: VISIT_READ_ON,
            userAgent:
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36; compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot",
        },
    },
    {
        operator: "Anthropic",
        purpose: "training",
        readOn: READ_ON,
        source: "https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler",
        token: "ClaudeBot",
    },
    {
        operator: "Anthropic",
        purpose: "search",
        readOn: READ_ON,
        source: "https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler",
        token: "Claude-SearchBot",
    },
    {
        operator: "Anthropic",
        purpose: "user",
        readOn: READ_ON,
        source: "https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler",
        token: "Claude-User",
    },
    {
        operator: "Perplexity",
        purpose: "search",
        readOn: READ_ON,
        source: "https://docs.perplexity.ai/guides/bots",
        token: "PerplexityBot",
        // The example string of https://docs.perplexity.ai/guides/bots, read 2026-12-23 (the page says the version number may change); the page names the address list as well.
        visit: {
            addressList: "https://www.perplexity.ai/perplexitybot.json",
            readOn: VISIT_READ_ON,
            userAgent: "Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
        },
    },
    // A control token without a crawler of its own: Google's existing crawlers read it.
    {
        operator: "Google",
        purpose: "training",
        readOn: READ_ON,
        source: "https://developers.google.com/crawling/docs/google-extended",
        token: "Google-Extended",
    },
    // Does not crawl: it only decides how data that Applebot collected is used.
    { operator: "Apple", purpose: "training", readOn: READ_ON, source: "https://support.apple.com/en-us/119829", token: "Applebot-Extended" },
    { operator: "Common Crawl", purpose: "archive", readOn: READ_ON, source: "https://commoncrawl.org/ccbot", token: "CCBot" },
    {
        operator: "Meta",
        purpose: "training",
        readOn: READ_ON,
        source: "https://developers.facebook.com/docs/sharing/webmasters/web-crawlers",
        token: "meta-externalagent",
    },
    {
        operator: "Meta",
        purpose: "search",
        readOn: READ_ON,
        source: "https://developers.facebook.com/docs/sharing/webmasters/web-crawlers",
        token: "meta-webindexer",
    },
    {
        operator: "Meta",
        purpose: "user",
        readOn: READ_ON,
        robotsMayNotApply: true,
        source: "https://developers.facebook.com/docs/sharing/webmasters/web-crawlers",
        token: "meta-externalfetcher",
    },
];

/** The purposes in the order a report lists them. */
const AI_CRAWLER_PURPOSES: ReadonlyArray<AiCrawlerPurpose> = ["training", "search", "user", "archive"];

/** The crawlers the check visits under their name, each with the string and the address list its operator documents. */
const VISITED_CRAWLERS: ReadonlyArray<AiCrawler & { visit: NonNullable<AiCrawler["visit"]> }> = AI_CRAWLERS.filter(
    (crawler): crawler is AiCrawler & { visit: NonNullable<AiCrawler["visit"]> } => crawler.visit !== undefined,
);

export type { AiCrawler, AiCrawlerPurpose };
export { AI_CRAWLER_PURPOSES, AI_CRAWLERS, VISITED_CRAWLERS };
