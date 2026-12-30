/**
 * The accessibility scan of a batch of pages (`POST /accessibility`) and the pages of batches a check takes (`a11yPages` of `POST /check`).
 * A batch scan reads only the addresses it is given, in the browser, and answers with what it read: it is data for the service to hand back to
 * the check of the same run, never a report and never sealed. What comes back in a check's body is validated here field by field, bounded,
 * and rebuilt, so nothing but the fields the rules read gets into a scan.
 */
import { checkUrl, withScheme } from "@/lib/public-url/url";
import type { BatchOutcome } from "@/lib/site-check/a11y/scan-site.server";
import type { A11yImpact, A11yNode, A11yPage, A11yPass, A11yRuleResult } from "@/lib/site-check/a11y/types";
import { MAX_BATCH_PAGES, MAX_GIVEN_PAGES, MAX_NODES_PER_RULE, MAX_TABS } from "@/lib/site-check/a11y/types";
import type { CheckHeaderSecret } from "@/lib/site-check/check-header";
import { checkHeaderOf } from "@/lib/site-check/check-header";
import { isRecord } from "@/lib/site-check/guards";
import type { NotRunReason } from "@/lib/site-check/http-types";
import { MAX_QUOTE_LENGTH } from "@/lib/site-check/message";
import { REASONS } from "@/lib/site-check/report/not-run";
import { hostWithoutWww, hostWithoutWwwOfUrl, isOnSite } from "@/lib/site-check/scan/scan";

/** The longest address of a page: the one a request's other lists allow. */
const MAX_ADDRESS_LENGTH = 1024;
/** What the scanner keeps of one pass: at most this many rules per list, and in `ruleIds` the ids of its four lists. */
const MAX_RULES_PER_LIST = 300;
const MAX_RULE_IDS = 4 * MAX_RULES_PER_LIST;
const MAX_ID_LENGTH = 100;

const WEB_ADDRESS = /^https?:\/\//i;
const IMPACTS: ReadonlyArray<A11yImpact> = ["critical", "minor", "moderate", "serious"];

const isAddress = (value: unknown): value is string => typeof value === "string" && value.length <= MAX_ADDRESS_LENGTH && WEB_ADDRESS.test(value);

const isNotRunReason = (value: unknown): value is NotRunReason => typeof value === "string" && (value === "unknown" || Object.hasOwn(REASONS, value));

const textOf = (value: unknown, limit: number): string | undefined => (typeof value === "string" && value.length <= limit ? value : undefined);

const countOf = (value: unknown): number | undefined => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined);

/** Every entry of a list read with `read`, or undefined when the list is too long or one entry does not have its shape. */
const listOf = <T>(value: unknown, limit: number, read: (entry: unknown) => T | undefined): T[] | undefined => {
    if (!Array.isArray(value) || value.length > limit) {
        return undefined;
    }

    const items = value.flatMap((entry: unknown) => {
        const item = read(entry);

        return item === undefined ? [] : [item];
    });

    return items.length === value.length ? items : undefined;
};

const nodeOf = (value: unknown): A11yNode | undefined => {
    const { selector, snippet } = isRecord(value) ? value : {};
    const sel = textOf(selector, MAX_QUOTE_LENGTH);
    const snip = textOf(snippet, MAX_QUOTE_LENGTH);

    return sel === undefined || snip === undefined ? undefined : { selector: sel, snippet: snip };
};

const ruleResultOf = (value: unknown): A11yRuleResult | undefined => {
    const { id, impact, nodeCount, nodes } = isRecord(value) ? value : {};
    const name = textOf(id, MAX_ID_LENGTH);
    const count = countOf(nodeCount);
    const list = listOf(nodes, MAX_NODES_PER_RULE, nodeOf);
    const level = IMPACTS.find((entry) => entry === impact);

    // JSON drops an impact that is undefined, so a missing one is a result without one; any other value is not an impact.
    if (name === undefined || count === undefined || list === undefined || (impact !== undefined && level === undefined)) {
        return undefined;
    }

    return { id: name, impact: level, nodeCount: count, nodes: list };
};

const passOf = (value: unknown): A11yPass | undefined => {
    const { inapplicable, incomplete, passes, ruleIds, violations } = isRecord(value) ? value : {};
    const notApplying = countOf(inapplicable);
    const passing = countOf(passes);
    const ids = listOf(ruleIds, MAX_RULE_IDS, (entry) => textOf(entry, MAX_ID_LENGTH));
    const unclear = listOf(incomplete, MAX_RULES_PER_LIST, ruleResultOf);
    const failing = listOf(violations, MAX_RULES_PER_LIST, ruleResultOf);

    if (notApplying === undefined || passing === undefined || ids === undefined || unclear === undefined || failing === undefined) {
        return undefined;
    }

    return { inapplicable: notApplying, incomplete: unclear, passes: passing, ruleIds: ids, violations: failing };
};

/**
 * One page of a batch as the scanner makes it, or undefined when it does not have that shape or is not on the site. The probes and the
 * best-practice pass are left out: a batch runs neither, and a page that carried them would judge probe rules the batch never ran. A batch
 * names its pages by address only, so its role is `rotation` and no other: a page that claimed to be the start page or the accessibility
 * information would be mistaken for the sample's.
 */
const batchPageOf = (value: unknown, site: string): A11yPage | undefined => {
    const { baseline, reason, role, state, url, wcag22 } = isRecord(value) ? value : {};
    const first = passOf(baseline);
    const second = passOf(wcag22);

    if (
        first === undefined ||
        second === undefined ||
        role !== "rotation" ||
        !isAddress(url) ||
        !isOnSite(url, site) ||
        (state !== "scanned" && state !== "not-scanned")
    ) {
        return undefined;
    }

    if (reason === undefined) {
        return { baseline: first, role, state, url, wcag22: second };
    }

    return isNotRunReason(reason) ? { baseline: first, reason, role, state, url, wcag22: second } : undefined;
};

/**
 * The pages of batches a check request carries: `undefined` when it carries none, `"invalid"` when the list is too long or one page does
 * not have its shape or is not on the checked site. A request whose address is not one the engine may check is answered as refused, so its
 * pages are not looked at.
 */
// eslint-disable-next-line sonarjs/function-return-type -- three answers on purpose: none sent, not its shape, or the pages
const batchPagesOf = (value: unknown, url: string): A11yPage[] | "invalid" | undefined => {
    if (value === undefined) {
        return undefined;
    }

    const checked = checkUrl(withScheme(url));

    if ("error" in checked) {
        return [];
    }

    const site = hostWithoutWww(checked.url.hostname);

    return listOf(value, MAX_BATCH_PAGES, (entry) => batchPageOf(entry, site)) ?? "invalid";
};

/** `tabs` of a request: how many pages are read side by side, 1 to `MAX_TABS`; `undefined` when none is sent, `"invalid"` for anything else. */
// eslint-disable-next-line sonarjs/function-return-type -- three answers on purpose: none sent, not its shape, or the count
const tabsOf = (value: unknown): number | undefined | "invalid" => {
    if (value === undefined) {
        return undefined;
    }

    return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= MAX_TABS ? value : "invalid";
};

/** `screenshots` of a request: only `true` asks, `false` is the same as none sent (`undefined`), and anything else is `"invalid"`. */
// eslint-disable-next-line sonarjs/function-return-type -- three answers on purpose: asked, not asked, or not its shape
const screenshotsOf = (value: unknown): true | undefined | "invalid" => {
    if (value === undefined || value === false) {
        return undefined;
    }

    return value === true ? true : "invalid";
};

/** What `POST /accessibility` asks: the verified site, the pages to read (1 to 60 addresses of that site) and how many to read side by side. */
interface BatchInput {
    /**
     * The secret header of the verified site (`check-header.ts`): the batches are the service's reads of a verified site's pages only, so the request needs no further flag. The browser's requests to the
     * site's own https addresses carry it, those to any other host never do.
     */
    checkHeader?: CheckHeaderSecret | undefined;
    origin: string;
    pages: string[];
    /** Take a picture of the first element of each violated rule, as the check does (only `true` asks). */
    screenshots?: true;
    tabs?: number | undefined;
}

/**
 * The request, or undefined when it does not have its shape. An origin the engine may not check, and a page that is not on that site, are the
 * caller's to answer (`isOnSiteOf`): they need the checked origin.
 */
const parseBatchInput = (body: unknown): BatchInput | undefined => {
    const { checkHeader: sentCheckHeader, origin, pages, respectRobots, screenshots: sentScreenshots, tabs: sentTabs } = isRecord(body) ? body : {};
    const checkHeader = checkHeaderOf(sentCheckHeader);
    const screenshots = screenshotsOf(sentScreenshots);
    const tabs = tabsOf(sentTabs);

    // A batch has no flag of its own that says the site is verified: the signature of the service's request does, as for the check. A batch that follows robots.txt is the free check's, which never gets the header.
    const isFollowingRobots = respectRobots !== undefined && respectRobots !== false;

    if (
        checkHeader === "invalid" ||
        (checkHeader !== undefined && isFollowingRobots) ||
        screenshots === "invalid" ||
        tabs === "invalid" ||
        typeof origin !== "string" ||
        !Array.isArray(pages) ||
        pages.length < 1 ||
        pages.length > MAX_GIVEN_PAGES ||
        !pages.every((page): page is string => isAddress(page))
    ) {
        return undefined;
    }

    return {
        ...(checkHeader !== undefined && { checkHeader }),
        origin,
        pages,
        ...(screenshots !== undefined && { screenshots }),
        ...(tabs !== undefined && { tabs }),
    };
};

/** Whether every page is on the site of the origin. */
const isOnSiteOf = (origin: string, pages: ReadonlyArray<string>): boolean => pages.every((page) => isOnSite(page, hostWithoutWwwOfUrl(origin)));

/** Reads a batch of pages, or says why it could not: injected so the tests do not open a browser. */
type BatchScan = (origin: string, input: { pages: string[]; screenshots: true | undefined; tabs: number | undefined }) => Promise<BatchOutcome>;

export type { BatchScan };
export { batchPagesOf, isAddress, isOnSiteOf, MAX_ADDRESS_LENGTH, parseBatchInput, screenshotsOf, tabsOf };
