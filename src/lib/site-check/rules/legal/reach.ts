import type { HttpScan, PageResponse } from "@/lib/site-check/http-types";
import type { LegalInput } from "@/lib/site-check/legal/input";
import type { LegalPageKind } from "@/lib/site-check/legal/pages";
import { isLinkedElsewhere } from "@/lib/site-check/legal/pages";
import { fine, found, judgedPages, legalPageOf, notFound, notRun, startGap } from "@/lib/site-check/rules/legal/shared";
import { listedPages, sortedPages } from "@/lib/site-check/rules/page-list";
import { parsedBody } from "@/lib/site-check/scan/html";
import { identityOf, isFixedPage, startPage, urlKey } from "@/lib/site-check/scan/scan";
import type { RuleResult } from "@/lib/site-check/types";

/**
 * Reachability of a legal page: is there a link at all, does the link lead to a page that answers, does every page that
 * was read link to it, and does the link say what it leads to. The same code serves the imprint and the privacy policy.
 * A rule that depends on a link that does not exist returns nothing: the rule for the missing link reports it.
 */

const LOGIN_PATH = /login|signin|sign-in|anmeld/i;

/** The addresses a page links to, resolved against the page and reduced to what identifies a page. */
const linkKeys = (page: PageResponse): Set<string> => {
    const keys = new Set<string>();

    for (const { href } of parsedBody(page).anchors) {
        if (!URL.canParse(href, page.finalUrl) || href.startsWith("#")) {
            continue;
        }

        const key = urlKey(new URL(href, page.finalUrl).href);

        if (key !== undefined) {
            keys.add(key);
        }
    }

    return keys;
};

const linkNotFound = (input: LegalInput, kind: LegalPageKind): RuleResult[] => {
    const gap = startGap(input.http);

    if (gap) {
        return [gap];
    }

    const legal = legalPageOf(input.http, kind);

    // On a one-page site the text is on the start page itself and needs no link. Inside another page it does: nobody looks for a privacy policy in the imprint.
    if (legal && (legal.isUnlinked !== true || legal.page === startPage(input.http))) {
        return [];
    }

    if (isLinkedElsewhere(input.http, kind)) {
        return [notRun("not-tested", "no-legal-page")];
    }

    // A link that sits in a page that was not read cannot be ruled out.
    const { reason, untested } = judgedPages(input.http);

    return untested.length > 0 ? [notRun("not-tested", reason, untested[0])] : [notFound({ url: input.http.origin })];
};

const unreachable = (input: LegalInput, kind: LegalPageKind): RuleResult[] => {
    const legal = legalPageOf(input.http, kind);

    if (!legal) {
        return [];
    }

    if (legal.failure) {
        return [notRun("not-tested", legal.failure, legal.url)];
    }

    if (!legal.response) {
        return [notRun("not-tested", "unknown", legal.url)];
    }

    const { finalUrl, status } = legal.response;
    const isLogin = LOGIN_PATH.test(new URL(finalUrl).pathname);

    return !isLogin && legal.page ? [] : [found({ status, url: finalUrl })];
};

interface Reach {
    /** Pages with a link to the target. */
    direct: PageResponse[];
    /** Pages from which no link and no second click leads to the target. */
    none: PageResponse[];
    total: number;
    /** Pages without a link to the target that link to one of the fixed pages that have one. */
    viaOne: PageResponse[];
}

/**
 * How far the target is from each page that was read, counted in clicks. The second click goes only through the pages every
 * check reads (the start page, the navigation, the legal and pinned pages), never through a sample page: what a page reaches
 * must not depend on which other pages the check happened to pick, or the same page would be judged differently from one
 * check to the next.
 */
const reachOf = (http: HttpScan, targets: ReadonlySet<string>): Reach & { reason: string; untested: string[] } => {
    const { pages, reason, untested } = judgedPages(http);
    const others = pages.filter((page) => !targets.has(urlKey(page.finalUrl) ?? ""));
    const keys = new Map(others.map((page) => [page, linkKeys(page)]));
    const hasTarget = (page: PageResponse): boolean => [...targets].some((target) => keys.get(page)?.has(target) === true);
    const direct = others.filter((page) => hasTarget(page));
    const directKeys = new Set(direct.filter((page) => isFixedPage(page)).map((page) => urlKey(page.finalUrl)));
    const directPages = new Set(direct);
    const rest = others.filter((page) => !directPages.has(page));
    const viaOne = rest.filter((page) => [...(keys.get(page) ?? [])].some((key) => directKeys.has(key)));
    const viaOnePages = new Set(viaOne);

    return { direct, none: rest.filter((page) => !viaOnePages.has(page)), reason, total: others.length, untested, viaOne };
};

const targetsOf = (http: HttpScan, kind: LegalPageKind): { keys: Set<string>; url: string } | undefined => {
    const legal = legalPageOf(http, kind);

    if (!legal || legal.isUnlinked === true || legal.isButton === true) {
        return undefined;
    }

    const keys = new Set(
        [urlKey(legal.url), legal.page ? urlKey(legal.page.finalUrl) : undefined, legal.page ? identityOf(legal.page) : undefined].filter(
            (key): key is string => key !== undefined,
        ),
    );

    return { keys, url: legal.url };
};

/**
 * One result for all the pages that were read and from which the target is not reached, however many they are: the finding's anchor is the rule and
 * the target, and the pages are named in plain text (up to ten, then the count). It is judged on the first of the pages in address order, so the
 * service closes it once that page was read again and no page lacks the link, never because a check happened to read other pages.
 */
const missingOnPages = (input: LegalInput, kind: LegalPageKind): RuleResult[] => {
    const target = targetsOf(input.http, kind);

    if (!target) {
        return [];
    }

    const reach = reachOf(input.http, target.keys);
    const urls = sortedPages(reach.none.map((page) => page.finalUrl));
    const results = urls.length === 0 ? [] : [{ ...found({ count: urls.length, ...listedPages(urls), target: target.url }), page: urls[0] }];

    return reach.untested.length > 0 ? [...results, notRun("not-tested", reach.reason, reach.untested[0])] : results;
};

const linkedOnEveryPage = (input: LegalInput, kind: LegalPageKind): RuleResult[] => {
    const target = targetsOf(input.http, kind);

    if (!target) {
        return [];
    }

    const reach = reachOf(input.http, target.keys);

    return reach.untested.length === 0 && reach.total > 0 && reach.direct.length === reach.total ? [fine({ target: target.url, total: reach.total })] : [];
};

const IMPRINT_WORDS = ["impressum", "imprint", "anbieterkennzeichnung", "legal notice", "anbieter"];

const imprintLinkText = (input: LegalInput): RuleResult[] => {
    const legal = legalPageOf(input.http, "imprint");

    if (!legal || legal.isUnlinked === true || legal.isButton === true) {
        return [];
    }

    const text = legal.text.toLowerCase();

    return IMPRINT_WORDS.some((word) => text.includes(word)) ? [] : [found({ text: legal.text, url: legal.url })];
};

export { imprintLinkText, linkedOnEveryPage, linkNotFound, missingOnPages, unreachable };
