import { truncateQuote } from "@/lib/site-check/message";
import { listedPages, sortedPages } from "@/lib/site-check/rules/page-list";
import type { ParsedHtml } from "@/lib/site-check/scan/html";
import { collapse } from "@/lib/site-check/scan/html";
import type { AcrossResult } from "@/lib/site-check/scan/scan";

/**
 * Pages that share one text (a title, a meta description): one result for each group of pages, which names up to ten of its pages. The text is the
 * only code span of the observation, so the finding's anchor is the rule and the text: it stays when pages join or leave the group, and two groups
 * are two findings. The group is judged on its first page (in address order) and the pages it was compared with, so the service withholds "fixed"
 * until they were all read again. Pages are named in plain text.
 */

const MAX_COMPARED = 20;
const BACKTICK = /`/g;

/** The shared text as the observation shows it in a code span: cut, and without a backtick that would end the span. */
const quoteOf = (text: string): string => truncateQuote(text).replaceAll(BACKTICK, "'");

/** The groups of pages whose text (compared without case and extra spaces) is the same. A page with no text is never in one. */
const duplicatesOf = (pages: { page: { finalUrl: string }; parsed: ParsedHtml }[], textOf: (parsed: ParsedHtml) => string | undefined): AcrossResult[] => {
    const groups = new Map<string, { text: string; urls: string[] }>();

    for (const { page, parsed } of pages) {
        const text = collapse(textOf(parsed) ?? "");
        const key = text.toLowerCase();
        const group = groups.get(key) ?? { text, urls: [] };

        group.urls.push(page.finalUrl);
        groups.set(key, group);
    }

    return [...groups]
        .filter(([key, group]) => key !== "" && group.urls.length > 1)
        .map(([, group]): AcrossResult => {
            const [first = "", ...others] = sortedPages(group.urls);

            return {
                comparedWith: others.slice(0, MAX_COMPARED),
                page: first,
                values: { count: others.length + 1, ...listedPages(group.urls), quote: quoteOf(group.text) },
            };
        });
};

export { duplicatesOf };
