/**
 * A finding's stable name across runs: its rule and the items it names. An item is a code span of the observation (a URL,
 * a host, a cookie, a header), so the same rule on another page is another finding, and a changed number in the wording
 * is not. The code spans are the same in every report language, so the anchor does not depend on the locale.
 *
 * The service computes the same anchor for reports stored before the engine sent it (`apps/service/lunora/lib/findings.ts`,
 * `findingKey`). The two must agree: both test suites assert the same fixtures.
 */

const ITEM = /`([^`]{1,300})`/g;

/** Code-point order, the order of a plain `sort()`: what the service's fallback uses, and the same in every locale. */
const byCodePoint = (a: string, b: string): number => {
    if (a === b) {
        return 0;
    }

    return a < b ? -1 : 1;
};

/** The code spans of an observation (with backticks), sorted and each once. */
const itemsOf = (observation: string): string[] =>
    // eslint-disable-next-line unicorn/no-array-sort -- the TypeScript lib target (ES2022) has no toSorted; the array is a copy
    [...new Set(Array.from(observation.matchAll(ITEM), (match: RegExpExecArray) => match[1] ?? ""))].sort(byCodePoint);

/** `ruleId` when the observation names nothing, otherwise `ruleId|item|item`. */
const anchorOf = (ruleId: string, observation: string): string => {
    const items = itemsOf(observation);

    return items.length === 0 ? ruleId : `${ruleId}|${items.join("|")}`;
};

/** The items that are absolute http(s) addresses. */
const urlsOf = (items: ReadonlyArray<string>): string[] => items.filter((item) => URL.canParse(item) && ["http:", "https:"].includes(new URL(item).protocol));

export { anchorOf, itemsOf, urlsOf };
