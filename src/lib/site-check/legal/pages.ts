import type { HttpScan, IncompleteRequest, LegalPageOverrides, PageResponse, PageRole } from "@/lib/site-check/http-types";
import { hasEmail, hasPostalAddress } from "@/lib/site-check/legal/keywords";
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
    /** The page is opened by a button with a click handler, not by a link. */
    isButton?: true | undefined;
    /** No link leads to it by its name: the text was found on a page that was read anyway (a one-page site, or a privacy policy inside the imprint). */
    isUnlinked?: true | undefined;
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

/** The usual names of the two pages. A link with more words than these may lead to another page about the same thing: an imprint generator, the privacy notice for applicants. */
const PLAIN_NAMES: Partial<Record<LegalPageKind, RegExp>> = {
    imprint: /^(?:zum |unser )?(?:impressum|imprint|legal notice|anbieterkennzeichnung)$/u,
    privacy:
        /^(?:zur |unsere )?(?:datenschutz(?:erklärung|hinweise?|bestimmungen|information(?:en)?|richtlinien?)?|privacy(?: policy| notice| statement)?|hinweise zum datenschutz)$/u,
};

/** The kinds a link points to: one, or both when one page is the imprint and the privacy policy ("Impressum & Datenschutz"). */
const kindsOf = (text: string, path: string): LegalPageKind[] => {
    const haystacks = [text.toLowerCase(), path.toLowerCase()];
    const kinds = KEYWORDS.filter(([, words]) => haystacks.some((haystack) => words.some((word) => haystack.includes(word)))).map(([kind]) => kind);
    const [first] = kinds;

    if (first === "imprint" && kinds.includes("privacy")) {
        return ["imprint", "privacy"];
    }

    // "Impressum | Widerrufsrecht": the imprint is named beside a kind that comes before it in the list.
    return first === "withdrawal" && text.toLowerCase().includes("impressum") ? ["withdrawal", "imprint"] : kinds.slice(0, 1);
};

/**
 * Footer links rank first, navigation links second, header links third, the rest last. A weak link ranks after every other of its place, and a link whose
 * text says more than the page's plain name ranks after a plain one of its place and of the next.
 */
const rank = (anchor: { isInFooter: boolean; isInHeader: boolean; isInNav: boolean; text: string }, kind: LegalPageKind): number => {
    const text = anchor.text.toLowerCase().trim();
    const weak = (WEAK_WORDS.some((word) => text.includes(word)) ? 0.5 : 0) + (PLAIN_NAMES[kind]?.test(text) === false ? 1.25 : 0);

    if (anchor.isInFooter) {
        return weak;
    }

    if (anchor.isInNav) {
        return weak + 1;
    }

    return weak + (anchor.isInHeader ? 2 : 3);
};

interface Candidate {
    isButton?: true;
    kind: LegalPageKind;
    text: string;
    url: string;
}

/** The legal kinds a link points to, when it points to a page of the site that looks like one. A bare `#` is a button (the cookie settings, for example), not a page. */
const candidatesOf = (anchor: { href: string; text: string }, base: string, site: string): Candidate[] => {
    if (anchor.href.trim() === "#" || !URL.canParse(anchor.href, base)) {
        return [];
    }

    const url = new URL(anchor.href, base);
    const isWithinPage = anchor.href.trim().startsWith("#");
    const isPage = isOnSite(url.href, site) && url.protocol.startsWith("http");
    // A link within the page ("Zum Inhalt springen" on the imprint itself) is named by its text only, and its target is a section: that is enough for an imprint or a policy.
    const kinds = isPage
        ? kindsOf(anchor.text, isWithinPage ? "" : url.pathname).filter((kind) => !isWithinPage || kind === "imprint" || kind === "privacy")
        : [];

    return kinds.map((kind) => {
        return { kind, text: anchor.text, url: url.href.split("#", 1)[0] ?? url.href };
    });
};

/** Which page wins a tie between two links of the same rank: the start page, then navigation, then legal pages, then the rest. */
const SOURCE_ORDER: Partial<Record<PageRole, number>> = { legal: 2, navigation: 1, start: 0 };

const sourcesInOrder = (scan: HttpScan): PageResponse[] => {
    const order = (page: PageResponse): number => (page.role === undefined ? 1 : (SOURCE_ORDER[page.role] ?? 3));
    // The pages arrive in the order their servers answer: sorted, two checks of an unchanged site choose the same page.
    const read = scan.pages.filter((page) => isReadPage(page)).sort((a, b) => (a.finalUrl < b.finalUrl ? -1 : Number(a.finalUrl > b.finalUrl)));

    return [0, 1, 2, 3].flatMap((position) => read.filter((page) => order(page) === position));
};

/** What a visitor can click on a page: the links, and after them the buttons that open an address. */
const clickablesOf = (source: PageResponse): { href: string; isButton?: true; isInFooter: boolean; isInHeader: boolean; isInNav: boolean; text: string }[] => {
    const { anchors, clickTargets } = parsedBody(source);

    return [
        ...anchors,
        ...clickTargets.map((href) => {
            return { href, isButton: true as const, isInFooter: false, isInHeader: false, isInNav: false, text: "" };
        }),
    ];
};

const IMPRINT_HEADING = /(?<!\p{L})(?:impressum|angaben gemäß|anbieterkennzeichnung)/giu;
const POLICY_HEADING = /datenschutz(?:erklärung|hinweis|bestimmung)/iu;
const POLICY_TEXT = /personenbezogene/iu;

/** More text than this is not searched: the keyword searches stay cheap, and what is past the limit is not seen. */
const MAX_TEXT_LENGTH = 400_000;

const readsAsImprint = (page: PageResponse): boolean => {
    const parsed = parsedBody(page);

    if (page.status !== 200 || parsed.text.length > MAX_TEXT_LENGTH) {
        return false;
    }

    const mentions = (text: string): number => text.match(IMPRINT_HEADING)?.length ?? 0;
    // The word in a link (to an imprint that was not found) is no heading.
    const linked = parsed.anchors.reduce((sum, anchor) => sum + mentions(anchor.text), 0);

    return mentions(parsed.text) > linked && hasPostalAddress(parsed.text, parsed) && hasEmail(parsed.text, parsed);
};

/** The answer per page: every legal rule asks for the legal pages again, and the text of a page does not change. */
const imprintAnswers = new WeakMap<PageResponse, boolean>();

/** The imprint on a page of a site that links to none: the first page read that says so and gives an address and an e-mail address. */
const imprintInText = (sources: PageResponse[]): PageResponse | undefined =>
    sources.find((page) => {
        const answer = imprintAnswers.get(page) ?? readsAsImprint(page);

        imprintAnswers.set(page, answer);

        return answer;
    });

const isPolicy = (page: PageResponse): boolean => {
    const { text } = parsedBody(page);

    return text.length <= MAX_TEXT_LENGTH && POLICY_HEADING.test(text) && POLICY_TEXT.test(text);
};

const unlinked = (kind: LegalPageKind, page: PageResponse): LegalPage => {
    return { isUnlinked: true, kind, page, response: page, text: "", url: page.finalUrl };
};

/** The responses the scan holds for an address: by the address that was requested and by the one it ended on. */
const responsesFor = (sources: PageResponse[], key: string | undefined): PageResponse[] =>
    sources.filter((page) => urlKey(page.url) === key || urlKey(page.finalUrl) === key);

const failureFor = (scan: HttpScan, key: string | undefined): IncompleteRequest["reason"] | undefined =>
    (scan.incomplete ?? []).find((entry) => urlKey(entry.url) === key)?.reason;

const LEGAL_OVERRIDE_KINDS = ["imprint", "privacy"] as const;
const MAX_LEGAL_OVERRIDE_LENGTH = 2048;

/** A named legal page address: a path starting with one slash or an http(s) URL, non-empty and within the limit. */
const isLegalPageAddress = (text: string): boolean =>
    text.length > 0 && text.length <= MAX_LEGAL_OVERRIDE_LENGTH && (text.startsWith("/") || /^https?:\/\//iu.test(text));

/** One legal page entry from the responses the scan holds for its address. */
const pageEntryOf = (
    scan: HttpScan,
    sources: PageResponse[],
    kind: LegalPageKind,
    url: string,
    text: string,
    isButton: boolean | undefined,
    isUnlinked = false,
): LegalPage => {
    const key = urlKey(url);
    const responses = responsesFor(sources, key);
    const fetched = responses.find((page) => page.status === 200);

    return {
        ...(isButton === true && { isButton: true as const }),
        ...(isUnlinked && { isUnlinked: true as const }),
        failure: failureFor(scan, key),
        kind,
        page: fetched,
        response: fetched ?? responses[0],
        text,
        url,
    };
};

/** The answer per scan: every legal rule asks for the legal pages again, and the scan does not change during rule evaluation. */
const legalPages = new WeakMap<HttpScan, LegalPage[]>();

/**
 * The legal pages the scan's pages link to, one per kind, in the order imprint, privacy, terms, withdrawal, shipping,
 * accessibility. Links to other sites and to files are ignored. A link whose page the scan did read carries it in
 * `page` (status 200 only) and in `response` (any status). A link whose request did not finish carries `failure`.
 */
const findLegalPages = (scan: HttpScan): LegalPage[] => {
    const cached = legalPages.get(scan);

    if (cached) {
        return cached;
    }

    const start = startPage(scan);
    const site = hostWithoutWwwOfUrl(start?.finalUrl ?? scan.origin);
    const sources = sourcesInOrder(scan);
    const found = new Map<LegalPageKind, { page: LegalPage; rank: number }>();
    const linked = new Map<string, { isButton?: true | undefined; text: string }>();

    for (const source of sources) {
        for (const anchor of clickablesOf(source)) {
            for (const candidate of candidatesOf(anchor, source.finalUrl, site)) {
                const linkKey = `${candidate.kind}|${urlKey(candidate.url) ?? candidate.url}`;

                if (!linked.has(linkKey)) {
                    linked.set(linkKey, { ...(anchor.isButton === true && { isButton: true as const }), text: candidate.text });
                }

                const place = rank(anchor, candidate.kind);

                if ((found.get(candidate.kind)?.rank ?? Infinity) > place) {
                    found.set(candidate.kind, {
                        page: pageEntryOf(scan, sources, candidate.kind, candidate.url, candidate.text, anchor.isButton),
                        rank: place,
                    });
                }
            }
        }
    }

    const imprint = found.get("imprint")?.page.page ?? imprintInText(sources);

    if (imprint && !found.has("imprint")) {
        found.set("imprint", { page: unlinked("imprint", imprint), rank: 0 });
    }

    // The privacy policy often stands below the imprint, and no link says so.
    if (imprint && !found.has("privacy") && isPolicy(imprint)) {
        found.set("privacy", { page: unlinked("privacy", imprint), rank: 0 });
    }

    // A page the owner named for the imprint or the privacy policy replaces the page a link chose, and is used even when no link leads to it.
    const overrides: LegalPageOverrides | undefined = scan.legalPageOverrides;

    if (overrides !== undefined) {
        for (const kind of LEGAL_OVERRIDE_KINDS) {
            const url = overrides[kind];

            if (url === undefined) {
                continue;
            }

            const link = linked.get(`${kind}|${urlKey(url) ?? url}`);

            found.set(kind, {
                page: pageEntryOf(scan, sources, kind, url, link?.text ?? "", link?.isButton, link === undefined),
                rank: -1,
            });
        }
    }

    const pages = (["imprint", "privacy", "terms", "withdrawal", "shipping", "accessibility"] as const).flatMap((kind) => found.get(kind)?.page ?? []);

    legalPages.set(scan, pages);

    return pages;
};

/** The owner-named pages that were actually read (status 200), for the report note; undefined when none was named and read. */
const readOwnerLegalPages = (scan: HttpScan): LegalPageOverrides | undefined => {
    const overrides = scan.legalPageOverrides;

    if (overrides === undefined) {
        return undefined;
    }

    const pages = findLegalPages(scan);
    const read: LegalPageOverrides = {};

    for (const kind of LEGAL_OVERRIDE_KINDS) {
        const url = overrides[kind];

        if (url !== undefined && pages.some((page) => page.kind === kind && page.page !== undefined)) {
            read[kind] = url;
        }
    }

    return Object.keys(read).length > 0 ? read : undefined;
};

/** True when a link names a page of this kind on another website: a shop can use the imprint of its owner's main site. */
const isLinkedElsewhere = (scan: HttpScan, kind: LegalPageKind): boolean => {
    const start = startPage(scan);
    const site = hostWithoutWwwOfUrl(start?.finalUrl ?? scan.origin);

    // The start page only: a policy links to the policies of the services it names.
    return (
        start !== undefined &&
        parsedBody(start).anchors.some(
            ({ href, text }) =>
                URL.canParse(href) &&
                /^https?:/iu.test(href) &&
                !isOnSite(href, site) &&
                kindsOf(text, "").includes(kind) &&
                kindsOf("", new URL(href).pathname).includes(kind),
        )
    );
};

export type { LegalPage, LegalPageKind };
export {
    findLegalPages,
    isLegalPageAddress,
    isLinkedElsewhere,
    KEYWORDS,
    LEGAL_OVERRIDE_KINDS,
    MAX_LEGAL_OVERRIDE_LENGTH,
    MAX_TEXT_LENGTH,
    readOwnerLegalPages,
};
