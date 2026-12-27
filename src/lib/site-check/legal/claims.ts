import type { HttpScan } from "@/lib/site-check/http-types";
import { truncateQuote } from "@/lib/site-check/message";
import { sortedPages } from "@/lib/site-check/rules/page-list";
import { isHtml, parsedBody } from "@/lib/site-check/scan/html";
import { isContentPage, isReadPage } from "@/lib/site-check/scan/scan";
import type { StructuredNode } from "@/lib/site-check/scan/structured-data";

/**
 * Finds advertising claims a business has to be able to prove, by their words. German words only. The lists are short on purpose: a word with
 * many honest uses ("grün", "nachhaltig", "ökologisch", "führend") is not in them. Nothing here says who makes the claim, about what, or
 * whether it is true.
 */

/**
 * General claims about the environment and claims of a neutral or positive effect on the climate, as whole words with their endings. A word right after a
 * negation ("nicht klimaneutral", "keine umweltfreundliche") is no claim.
 */
const ENVIRONMENT =
    /(?<![\p{L}\p{N}-])(?<!\b(?:nicht|kein|keine|keinen|keiner|keinem|weder)\s)(?:klima(?:neutral|positiv|freundlich)|(?:co2|co₂)[\s-]?(?:neutral|positiv|freundlich)|treibhausgasneutral|umwelt(?:freundlich|schonend|gerecht|verträglich)|naturfreundlich)(?:e[mnrs]?|ere[mnrs]?)?(?![\p{L}\p{N}])/giu;

/**
 * Claims of the first place in a market. "Nr. 1" alone is mostly a paragraph of a statute, so it counts only after an article, a possessive or the genitive of a
 * country, and not before what continues a citation ("die Nr. 1 des Anhangs"). "Marktführer" counts when the sentence says of whom: "wir sind
 * Marktführer", "als Marktführer", "Marktführer für ...". Someone else's ("für Marktführer", "Kunden wie Marktführer") does not.
 */
const TOP_POSITION: ReadonlyArray<RegExp> = [
    /(?<![\p{L}\p{N}])(?:die|der|ihre|unsere?|deutschlands|österreichs|europas)\s+(?:absolute\s+|unangefochtene\s+)?(?:nr\.?|nummer)\s*(?:1|eins)(?![\p{L}\p{N}.,]*\p{N})(?!\s*(?:des|bis|und|oder|abs|satz|lit|buchst|buchstabe|i\.|in verbindung)(?![\p{L}]))(?![\p{L}])/giu,
    /(?<![\p{L}\p{N}])(?:(?:wir sind|als|ist|sind)\s+(?:der\s+|die\s+)?(?:deutscher?\s+|europäischer?\s+)?|(?:deutschlands|österreichs|europas)\s+)marktführer(?:in)?(?![\p{L}])/giu,
    /(?<![\p{L}\p{N}])marktführer(?:in)?\s+(?:für|im bereich|in\s+(?:deutschland|österreich|europa|der|den))(?![\p{L}])/giu,
];

/** The structured data of an editorial text: an article reports on claims of others as often as it makes one. */
const EDITORIAL = new Set(["Article", "BlogPosting", "NewsArticle", "ScholarlyArticle", "TechArticle"]);

const isEditorial = (nodes: ReadonlyArray<StructuredNode>): boolean => nodes.some((node) => node.types.some((type) => EDITORIAL.has(type)));

interface Claims {
    /** The page the question names: the first address in code-point order, so it does not change with the order pages were read in. */
    page: string;
    /** The words as they stand on that page, each once, at most three. */
    quote: string;
}

const MAX_QUOTED = 3;
const OPENING_QUOTE = /[„“"»«‚‘'›]$/u;
const CLOSING_QUOTE = /^[“”"«»‘’'‹]/u;

/** The words stand alone in quotation marks: the page talks about the claim ("Aussagen wie „klimaneutral“") and does not make it. */
const isMention = (text: string, start: number, end: number): boolean =>
    OPENING_QUOTE.test(text.slice(Math.max(0, start - 1), start)) && CLOSING_QUOTE.test(text.slice(end, end + 1));

const quotesIn = (text: string, patterns: ReadonlyArray<RegExp>): string[] => {
    const seen = new Map<string, string>();

    for (const match of patterns
        .flatMap((pattern) => [...text.matchAll(pattern)])
        .filter((entry) => !isMention(text, entry.index, entry.index + entry[0].length))) {
        const words = match[0].replaceAll(/\s+/g, " ").trim();

        seen.set(words.toLowerCase(), seen.get(words.toLowerCase()) ?? words);
    }

    return [...seen.values()].slice(0, MAX_QUOTED);
};

/** The first content page with a claim, or undefined. Legal pages and editorial texts are left out. */
const findClaims = (http: HttpScan, patterns: ReadonlyArray<RegExp>): Claims | undefined => {
    const quotes = new Map<string, string[]>();

    for (const page of http.pages) {
        if (isReadPage(page) && isContentPage(page) && page.status === 200 && isHtml(page)) {
            const parsed = parsedBody(page);
            const found = isEditorial(parsed.structuredData.nodes) ? [] : quotesIn(parsed.text, patterns);

            if (found.length > 0) {
                quotes.set(page.finalUrl, found);
            }
        }
    }

    const [page] = sortedPages([...quotes.keys()]);

    return page === undefined
        ? undefined
        : { page, quote: truncateQuote((quotes.get(page) ?? []).map((words) => `„${words.replaceAll("`", "'")}“`).join(", ")) };
};

const environmentClaims = (http: HttpScan): Claims | undefined => findClaims(http, [ENVIRONMENT]);
const topPositionClaims = (http: HttpScan): Claims | undefined => findClaims(http, TOP_POSITION);

export type { Claims };
export { environmentClaims, topPositionClaims };
