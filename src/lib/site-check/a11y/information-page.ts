import type { SelectedPage } from "@/lib/site-check/a11y/select-pages";
import type { InformationPageFacts, StatementParts } from "@/lib/site-check/a11y/types";
import type { HttpScan, PageResponse } from "@/lib/site-check/http-types";
import type { LegalPage } from "@/lib/site-check/legal/pages";
import { findLegalPages } from "@/lib/site-check/legal/pages";
import type { ParsedHtml } from "@/lib/site-check/scan/html";
import { isHtml, parsedBody, parseHtml } from "@/lib/site-check/scan/html";
import { urlKey } from "@/lib/site-check/scan/scan";

/**
 * What the pages the HTTP scan fetched say about the accessibility information of BFSG Anlage 3 Nr. 1: whether there is
 * a page or a section of the terms for it, whether it names an authority (Nr. 1 d), and whether the selected pages link
 * to it. The result holds facts only, so the rule that reads it never sees page text. All of it is read off static
 * markup: a link that a script adds is not seen.
 */

const AUTHORITY = /marktüberwachung|marktueberwachung|market[- ]surveillance/i;
const TOPIC = /barrierefreiheit|accessibility/i;

const textOf = (page: PageResponse | undefined): string | undefined => (page === undefined ? undefined : parsedBody(page).text);

/**
 * Words for the parts of a statement, German and English. Each is a word search and nothing more, and the lists are wide on purpose: a note on a statement
 * that has the part is the costly miss, a part found by a stray word on a page that has none is the cheap one (the rule says what it did not read). So a
 * `Kontakt` or `Barrieren` in the main content counts, and so does a phone number written as digits. A word is written so that it does not match inside a common other word (`melden` in `anmelden`). The quantifiers of the
 * mail address are bounded, so a long run of word characters in a page (the text is the site's, not ours) costs a linear and not a quadratic search.
 */
const REQUIREMENTS =
    /barrierefreiheitsanforderung|\banforderungen\b|wcag|web content accessibility guidelines|bitv|en ?301 ?549|konform|vereinbar|accessibility requirement|conforms? to|conformance|conformant/i;
const BARRIERS =
    /vollständig (?:barrierefrei|konform|vereinbar)|fully (?:accessible|compliant|conformant)|nicht (?:\w+ )?(?:barrierefrei|konform|vereinbar|zugänglich)|teilweise|vollumfänglich|mängel|barrieren|einschränkung|keine[^.]{0,80}bekannt|(?:not|partly|partially) (?:fully )?(?:accessible|conform|compliant)|non-?complian|known (?:barriers|issues)|non-accessible|limitations|no known/i;
const FEEDBACK =
    /rückmeldung|feedback|mitteilen|\bmelden\b|kontakt|telefon|\btel\b|hotline|\bfax\b|\bphone\b|e-?mail|\+?\d[\d ()/-]{6,30}|\(at\)|\[at\]|schreiben sie uns|wenden sie sich|contact|get in touch|report an? (?:\w+ )?(?:barrier|issue|problem)|[\w+.-]{1,64}@[\w-]{1,63}\.[a-z]{2,24}/i;
const ENFORCEMENT = /schlichtung|durchsetzung|beschwerde|complaint|enforcement|mediation|conciliation/i;

const MIN_WORDS = 40;

/** True when an anchor is a way to make contact that is not in the text: a mail or phone link, or a mail address that the host hides from scripts. */
const isContactLink = (href: string): boolean => /^(?:mailto|tel):/i.test(href.trim()) || href.includes("/cdn-cgi/l/email-protection");
const DOCUMENT = /\.(?:pdf|docx?|odt|rtf)$/i;
const DOCUMENT_TOPIC = /barrierefrei|accessib/i;
const HEADING = /<h1\b[^>]{0,300}>([\s\S]{0,300}?)<\/h1>/i;
const FURNITURE = ["header", "nav", "footer"] as const;

/**
 * The page without its `header`, `nav` and `footer` elements. What a page says there is on every page of the site (a link to the accessibility
 * statement, `Kontakt`, a `mailto:`), so it is no evidence that this page is a statement or has a part of one. Cut by tag depth in one pass per element,
 * and left as it is when an element is not closed. The trade-off: a statement that has its only contact in the footer is asked about the way to report barriers.
 */
const withoutFurniture = (body: string): string => {
    let rest = body;

    for (const name of FURNITURE) {
        const tag = new RegExp(`<(/?)${name}\\b`, "gi");
        const kept: string[] = [];
        let copied = 0;
        let depth = 0;
        let start = -1;

        for (const match of rest.matchAll(tag)) {
            const isClose = match[1] === "/";

            if (!isClose && depth === 0) {
                start = match.index;
            }

            depth += isClose ? -1 : 1;

            if (depth === 0 && isClose && start !== -1) {
                const end = rest.indexOf(">", match.index);

                if (end === -1) {
                    break;
                }

                kept.push(rest.slice(copied, start));
                copied = end + 1;
                start = -1;
            }

            depth = Math.max(depth, 0);
        }

        rest = kept.length === 0 ? rest : kept.join("") + rest.slice(copied);
    }

    return rest;
};

/** True when a link of the main content leads to a document whose text or address is about accessibility. */
const linksToStatementDocument = (anchors: ParsedHtml["anchors"], base: string): boolean =>
    anchors.some((anchor) => {
        const path = URL.canParse(anchor.href, base) ? new URL(anchor.href, base).pathname : "";

        return DOCUMENT.test(path) && DOCUMENT_TOPIC.test(`${anchor.text} ${path}`);
    });

/** The parts a page has words for and why a missing one proves nothing, or nothing at all when the page was not read. Only the main content counts (`withoutFurniture`). */
const statementOf = (page: PageResponse | undefined): Pick<InformationPageFacts, "parts" | "partsGap"> => {
    if (page === undefined) {
        return {};
    }

    if (!isHtml(page)) {
        return { partsGap: "not-a-page" };
    }

    const main = withoutFurniture(page.body);
    const { anchors, text } = main === page.body ? parsedBody(page) : parseHtml(main);
    const parts: StatementParts = {
        barriers: BARRIERS.test(text),
        enforcement: ENFORCEMENT.test(text) || AUTHORITY.test(text),
        feedback: FEEDBACK.test(text) || anchors.some((anchor) => isContactLink(anchor.href)),
        requirements: REQUIREMENTS.test(text),
    };
    const isAboutTopic = TOPIC.test(text) || TOPIC.test(parsedBody(page).title ?? "") || TOPIC.test(HEADING.exec(page.body)?.[1] ?? "");

    if (!isAboutTopic || text.split(/\s+/).length < MIN_WORDS) {
        return { parts, partsGap: "not-a-statement" };
    }

    return linksToStatementDocument(anchors, page.finalUrl) ? { parts, partsGap: "statement-as-document" } : { parts };
};

/** True when the text of a page names the topic and an authority, which is what a section of the terms has to do. */
const hasSection = (page: LegalPage | undefined): boolean => {
    const text = textOf(page?.page);

    return text !== undefined && TOPIC.test(text) && AUTHORITY.test(text);
};

/** True when some anchor of the page leads to the address. */
const hasLinkTo = (page: PageResponse, key: string): boolean =>
    parsedBody(page).anchors.some((anchor) => {
        if (!URL.canParse(anchor.href, page.finalUrl)) {
            return false;
        }

        return urlKey(new URL(anchor.href, page.finalUrl).href) === key;
    });

const informationPageFacts = (scan: HttpScan, selected: ReadonlyArray<SelectedPage>): InformationPageFacts => {
    const legal = findLegalPages(scan);
    const own = legal.find((entry) => entry.kind === "accessibility");
    const terms = legal.find((entry) => entry.kind === "terms");
    // A terms page that a check following robots.txt did not read (`page-not-read`) may hold the section: what is not read is not "not found", so it stands as the holder, with no authority known.
    const holder = own ?? (hasSection(terms) || terms?.failure === "page-not-read" ? terms : undefined);

    if (holder === undefined) {
        return { authorityNamed: undefined, kind: "none", linkable: 0, linkedFrom: 0, truncated: false, url: undefined };
    }

    const key = urlKey(holder.url) ?? holder.url;
    const text = textOf(holder.page);
    const isTermsNamesAuthority = holder !== terms && hasSection(terms);
    const readers = selected
        .map((entry) => scan.pages.find((page) => page.status === 200 && urlKey(page.finalUrl) === (urlKey(entry.url) ?? entry.url)))
        .filter((page): page is PageResponse => page !== undefined && urlKey(page.finalUrl) !== key && page.truncated !== true && isHtml(page));

    return {
        authorityNamed: text === undefined ? undefined : AUTHORITY.test(text) || isTermsNamesAuthority,
        kind: holder === own ? "own-page" : "terms-section",
        linkable: readers.length,
        linkedFrom: readers.filter((page) => hasLinkTo(page, key)).length,
        ...statementOf(holder.page),
        truncated: holder.page?.truncated === true,
        url: holder.url,
    };
};

export default informationPageFacts;
