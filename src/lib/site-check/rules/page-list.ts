import { truncateQuote } from "@/lib/site-check/message";
import type { MessageValues } from "@/lib/site-check/types";

/**
 * Pages named in the plain text of one finding: the first `MAX_LISTED` as paths, then "and N more". The pages are plain text and
 * never code spans, so a finding keeps its anchor (`report/anchor.ts`) when the set of pages around it changes with the pages a check
 * read. The two languages are two values, as the word for "more" differs.
 */

/** The pages one message names; the rest is counted. */
const MAX_LISTED = 10;
const MAX_PATH_LENGTH = 100;
const BACKTICK = /`/g;

const pathOf = (url: string): string => {
    const path = URL.canParse(url) ? `${new URL(url).pathname}${new URL(url).search}` : url;

    // A backtick in the text would open a code span and change the finding's anchor.
    return truncateQuote(path.replaceAll(BACKTICK, "'"), MAX_PATH_LENGTH);
};

/** Code-point order, so the same pages are listed in the same order whatever order a check read them in. */
const byCodePoint = (a: string, b: string): number => {
    if (a === b) {
        return 0;
    }

    return a < b ? -1 : 1;
};

/** The addresses in a stable order, each once. */
const sortedPages = (urls: ReadonlyArray<string>): string[] =>
    // eslint-disable-next-line unicorn/no-array-sort -- the TypeScript lib target has no toSorted; the array is a copy
    [...new Set(urls)].sort(byCodePoint);

/** `listedDe` and `listedEn`: `/a, /b … und 3 weitere`. Pass the pages in any order. */
const listedPages = (urls: ReadonlyArray<string>): MessageValues => {
    const pages = sortedPages(urls);
    const list = pages
        .slice(0, MAX_LISTED)
        .map((url) => pathOf(url))
        .join(", ");
    const more = pages.length - MAX_LISTED;

    return {
        listedDe: more > 0 ? `${list} und ${String(more)} weitere` : list,
        listedEn: more > 0 ? `${list} and ${String(more)} more` : list,
    };
};

export { listedPages, MAX_LISTED, sortedPages };
