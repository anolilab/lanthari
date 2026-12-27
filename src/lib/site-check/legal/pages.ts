import type { HttpScan, IncompleteRequest, PageResponse, PageRole } from "@/lib/site-check/http-types";
import { parsedBody } from "@/lib/site-check/scan/html";
import { hostWithoutWwwOfUrl, isOnSite, isReadPage, startPage, urlKey } from "@/lib/site-check/scan/scan";

/**
 * Finds the legal pages of a site from the links its pages show: imprint, privacy policy, terms, withdrawal, shipping
 * and payment, and accessibility statement. The imprint, privacy and shop rules all start here, so they judge the same
 * pages. A kind is found by the text of a link or by a word in its address; footer links come first, then navigation
 * links, then any other link. A link that is about consent or settings is a weak candidate: within one place it ranks
 * after a link that is not.
 */

type LegalPageKind = "accessibility" | "imprint" | "privacy" | "shipping" | "terms" | "withdrawal";

interface LegalPage {
    /** Why the request for this page did not finish. Undefined when it finished or was never made. */
    failure?: IncompleteRequest["reason"] | undefined;
    kind: LegalPageKind;
    /** The fetched page, when the scan read it and it answered with status 200. Undefined otherwise. */
    page?: PageResponse | undefined;
    /** What the scan holds for this address whatever the status (a 404 for example). Undefined when nothing was requested. */
    response?: PageResponse | undefined;
    /** The text of the link that led here. */
    text: string;
    url: string;
}

/** Lower-case words, matched against the link text and the path. Specific kinds come first so "AGB und Widerruf" is not lost. */
const KEYWORDS: ReadonlyArray<readonly [LegalPageKind, ReadonlyArray<string>]> = [
    ["withdrawal", ["widerruf", "right of withdrawal", "cancellation policy", "cancellation-policy"]],
    ["accessibility", ["barrierefreiheit", "accessibility"]],
    ["imprint", ["impressum", "imprint", "anbieterkennzeichnung", "legal notice", "legal-notice"]],
    ["privacy", ["datenschutz", "privacy"]],
    ["shipping", ["versand", "lieferung", "zahlung", "shipping", "delivery", "payment"]],
    ["terms", ["agb", "allgemeine geschäftsbedingungen", "terms", "nutzungsbedingungen", "geschäftsbedingungen"]],
];

/** Words in a link's text that make it a link to a consent or cookie control rather than to the page itself. */
const WEAK_WORDS = ["consent", "einstellung", "einwilligung", "preferences", "settings"];

const kindOf = (text: string, path: string): LegalPageKind | undefined => {
    const haystacks = [text.toLowerCase(), path.toLowerCase()];

    return KEYWORDS.find(([, words]) => haystacks.some((haystack) => words.some((word) => haystack.includes(word))))?.[0];
};

/** Footer links rank first, navigation links second, header links third, the rest last. A weak link ranks after every other. */
const rank = (anchor: { isInFooter: boolean; isInHeader: boolean; isInNav: boolean; text: string }): number => {
    // A weak link loses to a strong one in the same place, and only there.
    const weak = WEAK_WORDS.some((word) => anchor.text.toLowerCase().includes(word)) ? 0.5 : 0;

    if (anchor.isInFooter) {
        return weak;
    }

    if (anchor.isInNav) {
        return weak + 1;
    }

    return weak + (anchor.isInHeader ? 2 : 3);
};

interface Candidate {
    kind: LegalPageKind;
    text: string;
    url: string;
}

/** The legal kind a link points to, when it points to a page of the site that looks like one. */
const candidateOf = (anchor: { href: string; text: string }, base: string, site: string): Candidate | undefined => {
    if (!URL.canParse(anchor.href, base)) {
        return undefined;
    }

    const url = new URL(anchor.href, base);
    const kind = isOnSite(url.href, site) && url.protocol.startsWith("http") ? kindOf(anchor.text, url.pathname) : undefined;

    return kind === undefined ? undefined : { kind, text: anchor.text, url: url.href.split("#", 1)[0] ?? url.href };
};

/** Which page wins a tie between two links of the same rank: the start page, then navigation, then legal pages, then the rest. */
const SOURCE_ORDER: Partial<Record<PageRole, number>> = { legal: 2, navigation: 1, start: 0 };

const sourcesInOrder = (scan: HttpScan): PageResponse[] => {
    const order = (page: PageResponse): number => (page.role === undefined ? 1 : (SOURCE_ORDER[page.role] ?? 3));
    const read = scan.pages.filter((page) => isReadPage(page));

    return [0, 1, 2, 3].flatMap((position) => read.filter((page) => order(page) === position));
};

/** The responses the scan holds for an address: by the address that was requested and by the one it ended on. */
const responsesFor = (sources: PageResponse[], key: string | undefined): PageResponse[] =>
    sources.filter((page) => urlKey(page.url) === key || urlKey(page.finalUrl) === key);

const failureFor = (scan: HttpScan, key: string | undefined): IncompleteRequest["reason"] | undefined =>
    (scan.incomplete ?? []).find((entry) => urlKey(entry.url) === key)?.reason;

/**
 * The legal pages the scan's pages link to, one per kind, in the order imprint, privacy, terms, withdrawal, shipping,
 * accessibility. Links to other sites and to files are ignored. A link whose page the scan did read carries it in
 * `page` (status 200 only) and in `response` (any status). A link whose request did not finish carries `failure`.
 */
const findLegalPages = (scan: HttpScan): LegalPage[] => {
    const start = startPage(scan);
    const site = hostWithoutWwwOfUrl(start?.finalUrl ?? scan.origin);
    const sources = sourcesInOrder(scan);
    const found = new Map<LegalPageKind, { page: LegalPage; rank: number }>();

    for (const source of sources) {
        for (const anchor of parsedBody(source).anchors) {
            const candidate = candidateOf(anchor, source.finalUrl, site);
            const isBetter = candidate !== undefined && (found.get(candidate.kind)?.rank ?? Infinity) > rank(anchor);

            if (candidate && isBetter) {
                const key = urlKey(candidate.url);
                const responses = responsesFor(sources, key);
                const fetched = responses.find((page) => page.status === 200);

                found.set(candidate.kind, {
                    page: { ...candidate, failure: failureFor(scan, key), page: fetched, response: fetched ?? responses[0] },
                    rank: rank(anchor),
                });
            }
        }
    }

    return (["imprint", "privacy", "terms", "withdrawal", "shipping", "accessibility"] as const).flatMap((kind) => found.get(kind)?.page ?? []);
};

export type { LegalPage, LegalPageKind };
export { findLegalPages, KEYWORDS };
