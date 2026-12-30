import type { HttpScan, PageResponse } from "@/lib/site-check/http-types";
import type { LegalInput } from "@/lib/site-check/legal/input";
import type { LegalPage, LegalPageKind } from "@/lib/site-check/legal/pages";
import { findLegalPages, MAX_TEXT_LENGTH } from "@/lib/site-check/legal/pages";
import type { ParsedHtml } from "@/lib/site-check/scan/html";
import { isHtml, parsedBody } from "@/lib/site-check/scan/html";
import { coverage, identityOf, incompleteFor, startPage } from "@/lib/site-check/scan/scan";
import type { MessageValues, RuleResult } from "@/lib/site-check/types";

/**
 * What the legal rules share: finding the page a rule judges, saying why a rule did not run, and the shapes of result.
 * A page that cannot be read as text (cut at the size limit, cut off, a request that did not finish, built by a script)
 * gives `not-tested` with a reason, never `not-found-by-text-search`: what is missing from it is not proof of absence.
 */

/** Fewer characters of text than this in the source: the page is probably built by a script after loading. */
const MIN_TEXT_LENGTH = 150;

const GERMAN_WORDS = /\b(?:und|der|die|das|nicht|wir|ist|mit|von|für|auf|sind|bei|zur|zum)\b/giu;
const ENGLISH_WORDS = /\b(?:the|and|of|is|are|we|our|you|your|with|for|to|that|this)\b/giu;
/** English words needed before a page without a German language tag counts as English. */
const ENGLISH_MINIMUM = 12;

/** With this many English words and only a few German ones a text is English whatever its language tag says: a German site can show its English policy unchanged. */
const ENGLISH_TEXT = 150;

/** True when the page is in a language the keyword searches do not cover: they are German. */
const isOtherLanguage = (lang: string | undefined, text: string): boolean => {
    const german = text.match(GERMAN_WORDS)?.length ?? 0;
    const english = text.match(ENGLISH_WORDS)?.length ?? 0;

    if (english >= ENGLISH_TEXT && english > german * 4) {
        return true;
    }

    if (lang !== undefined && lang !== "") {
        return !lang.toLowerCase().startsWith("de") && german < 3;
    }

    return english >= ENGLISH_MINIMUM && english > german * 2;
};

/** The `<script>` elements of a page, with their tag and their content, so a loader that builds an address in an inline script counts and a mention in the text does not. */
const scriptElements = (body: string): string[] => {
    const lower = body.toLowerCase();
    const elements: string[] = [];
    let from = lower.indexOf("<script");

    while (from !== -1) {
        const close = lower.indexOf("</script", from);
        const end = close === -1 ? body.length : close;

        elements.push(body.slice(from, end));
        from = lower.indexOf("<script", end);
    }

    return elements;
};

/** A result that did not run. `reason` is a code the report has a text for. */
const notRun = (state: "not-applicable" | "not-tested", reason: string, url = ""): RuleResult => {
    return { state, values: { count: url === "" ? 0 : 1, reason, url } };
};

const notFound = (values: MessageValues): RuleResult => {
    return { state: "not-found-by-text-search", values };
};

const found = (values: MessageValues): RuleResult => {
    return { state: "found", values };
};

const ask = (values: MessageValues): RuleResult => {
    return { state: "owner-question", values };
};

const fine = (values: MessageValues): RuleResult => {
    return { severity: "ok", state: "ok", values };
};

/** A page as a rule reads it. */
interface ReadPage {
    legal: LegalPage;
    page: PageResponse;
    parsed: ParsedHtml;
    text: string;
    /** The address the page ended on. */
    url: string;
}

const isResult = (value: ReadPage | RuleResult): value is RuleResult => "state" in value;

/** Why the start page cannot be the base of a judgment, as a result, or undefined when it can. */
const startGap = (http: HttpScan): RuleResult | undefined => {
    const missed = incompleteFor(http, ["start"])[0];

    if (missed) {
        return notRun("not-tested", missed.reason, missed.url);
    }

    const start = startPage(http);

    return start?.status === 200 && isHtml(start) ? undefined : notRun("not-tested", "start-page", start?.finalUrl ?? http.origin);
};

/** The page a legal link leads to, read as text, or the result that says why it cannot be. */
const readLegalPage = (legal: LegalPage): ReadPage | RuleResult => {
    if (legal.failure) {
        return notRun("not-tested", legal.failure, legal.url);
    }

    const { page } = legal;

    if (!page) {
        // An answer that is not a 200 is a page that is not there; no answer at all means the fetcher did not get to it.
        return notRun("not-tested", legal.response ? "no-legal-page" : "unknown", legal.url);
    }

    const parsed = parsedBody(page);

    if (page.truncated === true) {
        return notRun("not-tested", "truncated", page.finalUrl);
    }

    if (!isHtml(page) || parsed.isCut) {
        return notRun("not-tested", "malformed", page.finalUrl);
    }

    // Only the menu and the footer are in the source: the page shows its own text with a script.
    const hasFrameOnly = parsed.mainText !== "" && parsed.mainText.length < MIN_TEXT_LENGTH;

    if (parsed.text.length < MIN_TEXT_LENGTH || hasFrameOnly) {
        return notRun("not-tested", "no-text", page.finalUrl);
    }

    if (parsed.text.length > MAX_TEXT_LENGTH) {
        return notRun("not-tested", "truncated", page.finalUrl);
    }

    if (isOtherLanguage(parsed.lang, parsed.text)) {
        return notRun("not-tested", "not-german", page.finalUrl);
    }

    return { legal, page, parsed, text: parsed.text, url: page.finalUrl };
};

const legalPageOf = (http: HttpScan, kind: LegalPageKind): LegalPage | undefined => findLegalPages(http).find((entry) => entry.kind === kind);

/** The page of a kind, read as text, or the result that says why a rule cannot judge it. */
const readPageOfKind = (input: LegalInput, kind: LegalPageKind): ReadPage | RuleResult => {
    const gap = startGap(input.http);

    if (gap) {
        return gap;
    }

    const legal = legalPageOf(input.http, kind);

    return legal ? readLegalPage(legal) : notRun("not-tested", "no-legal-page");
};

/** Runs a check on the page of a kind. When the page cannot be read, the result says so. */
const onPage = (input: LegalInput, kind: LegalPageKind, check: (page: ReadPage) => RuleResult | RuleResult[] | undefined): RuleResult[] => {
    const read = readPageOfKind(input, kind);

    return isResult(read) ? [read] : [check(read) ?? []].flat();
};

/** The text of the pages of several kinds, and the ones that could not be read. Absence in unread pages is no proof. */
interface Searched {
    gaps: RuleResult[];
    pages: ReadPage[];
}

const NOT_A_GAP = new Set(["no-legal-page", "unknown"]);

const searchPages = (input: LegalInput, kinds: ReadonlyArray<LegalPageKind>): Searched => {
    const gap = startGap(input.http);

    if (gap) {
        return { gaps: [gap], pages: [] };
    }

    const wanted = new Set(kinds);
    const reads = findLegalPages(input.http)
        .filter((entry) => wanted.has(entry.kind))
        .map((entry) => readLegalPage(entry));

    // A page that was never requested or that answered with an error does not hold a notice, and is not a gap in the search.
    const gaps = reads.filter((entry): entry is RuleResult => isResult(entry) && !NOT_A_GAP.has(String(entry.values.reason)));

    return { gaps, pages: reads.filter((entry): entry is ReadPage => !isResult(entry)) };
};

/** The pages a reachability rule looks at: complete content pages and complete legal pages, each address once. */
const judgedPages = (http: HttpScan): { pages: PageResponse[]; reason: string; untested: string[] } => {
    const { complete, reason, untested } = coverage(http);
    const legal = http.pages.filter((page) => page.role === "legal" && page.status === 200 && isHtml(page) && page.truncated !== true);
    const seen = new Set<string | undefined>();
    const pages = [...complete, ...legal].filter((page) => {
        const key = identityOf(page);
        const isNew = !seen.has(key);

        seen.add(key);

        return isNew;
    });

    return { pages, reason, untested };
};

export type { ReadPage };
export {
    ask,
    fine,
    found,
    isOtherLanguage,
    isResult,
    judgedPages,
    legalPageOf,
    notFound,
    notRun,
    onPage,
    readLegalPage,
    readPageOfKind,
    scriptElements,
    searchPages,
    startGap,
};
