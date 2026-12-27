import type { PageResponse } from "@/lib/site-check/http-types";
import type { LegalInput } from "@/lib/site-check/legal/input";
import { truncateQuote } from "@/lib/site-check/message";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { vendorOnPage } from "@/lib/site-check/rules/legal/page-hosts";
import { ask, startGap } from "@/lib/site-check/rules/legal/shared";
import { uwg2At6b, uwg5b3 } from "@/lib/site-check/rules/legal/sources";
import { sortedPages } from "@/lib/site-check/rules/page-list";
import { isHtml, parsedBody } from "@/lib/site-check/scan/html";
import { isReadPage, startPage } from "@/lib/site-check/scan/scan";
import type { StructuredNode } from "@/lib/site-check/scan/structured-data";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";
import type { VendorEntry } from "@/lib/site-check/vendors/registry";
import { matchHost } from "@/lib/site-check/vendors/registry";

/**
 * A page that was read has structured data about ratings or reviews, or loads the widget of a review service the check knows. UWG § 5b Abs. 3
 * (Germany, since 28 May 2022) and UWG § 2 Abs. 6b (Austria) make the information whether and how a business ensures that published reviews
 * come from consumers who actually used or bought the product material, where the business makes such reviews available. The rule asks the owner
 * whether the site says that. It does not say that the reviews are fake, that the site makes them available itself (a page can show a rating that
 * a service renders for another business), that they are reviews by consumers of goods or services, or that nothing is said somewhere the check did
 * not read. The Swiss UWG (Art. 3) has no such provision in the text that was read, so the check is not run for a Swiss site (`area-decisions.ts`).
 *
 * Structured data counts as follows, so that the rule does not fire on what is no customer rating. A rating or a review of a creative work (a
 * recipe, an article, a book, a film, a video) is a reader's, not a customer's, and is skipped. An `AggregateRating` or an `aggregateRating`
 * property counts. A `Review` alone does not: a single review is an editorial text by an author about a product as often as a customer's, so
 * reviews count only when a page lists at least two of them.
 *
 * The widgets are the hosts that the services' own documentation or repositories name for their review widgets, read on the day in each entry.
 * Services whose documentation does not name a host are not listed: add one with the page that names it. A mention of a service in the text
 * of a page does not count, only an address that the page loads or an inline script that names the host (`page-hosts.ts`).
 */

const READ_ON = "2026-12-20";

/** The review services the check recognises by the host of their widget. */
const REVIEW_WIDGETS: ReadonlyArray<VendorEntry> = [
    {
        confidence: "confirmed",
        hosts: ["widget.trustpilot.com"],
        role: "other",
        source: { readOn: READ_ON, url: "https://github.com/trustpilot/demo-trustbox-nativeapps/blob/master/Android/README.md" },
        vendor: "Trustpilot",
    },
    {
        confidence: "confirmed",
        hosts: ["integrations.etrusted.com"],
        role: "other",
        source: { readOn: READ_ON, url: "https://developers.etrusted.com/docs/review-widgets" },
        vendor: "Trusted Shops",
    },
    {
        confidence: "confirmed",
        hosts: ["widgets.trustedshops.com"],
        role: "other",
        source: { readOn: READ_ON, url: "https://developers.etrusted.com/docs/trustbadge-setup" },
        vendor: "Trusted Shops",
    },
    {
        confidence: "confirmed",
        hosts: ["cdn-widgetsrepository.yotpo.com"],
        role: "other",
        source: { readOn: READ_ON, url: "https://github.com/YotpoLtd/woocommerce-plugin-yotpo-reviews/pull/101" },
        vendor: "Yotpo",
    },
    {
        confidence: "confirmed",
        hosts: ["cdn.judge.me"],
        role: "other",
        source: { readOn: READ_ON, url: "https://judge.me/help/en/articles/8278390-build-integrations-with-judge-me" },
        vendor: "Judge.me",
    },
];

/** The types of the thing a rating or a review is about when it is a creative work: readers rate those, not customers. */
const CREATIVE_WORKS = new Set([
    "Article",
    "Blog",
    "BlogPosting",
    "Book",
    "Course",
    "CreativeWork",
    "Episode",
    "HowTo",
    "Movie",
    "MusicAlbum",
    "MusicRecording",
    "NewsArticle",
    "Recipe",
    "TVSeries",
    "VideoObject",
    "WebPage",
]);

const isCreativeWork = (node: StructuredNode | undefined): boolean => node?.types.some((type) => CREATIVE_WORKS.has(type)) === true;

const MAX_DEPTH = 8;

/** The names of the structured data that show customer ratings or reviews on a page, sorted: `AggregateRating`, and `Review` when there are at least two. */
const structuredSources = (page: PageResponse): string[] => {
    const found = new Set<string>();
    let reviews = 0;

    const visit = (node: StructuredNode, parent: StructuredNode | undefined, depth: number): void => {
        if (!node.isReference) {
            const rated = node.types.includes("AggregateRating") ? parent : node;

            if ((node.types.includes("AggregateRating") || node.properties.has("aggregateRating")) && !isCreativeWork(rated)) {
                found.add("AggregateRating");
            }

            if (node.types.includes("Review") && !isCreativeWork(parent)) {
                reviews += 1;
            }
        }

        if (depth < MAX_DEPTH) {
            for (const value of [...node.properties.values()].flat()) {
                if (typeof value !== "string") {
                    visit(value, node, depth + 1);
                }
            }
        }
    };

    for (const node of parsedBody(page).structuredData.nodes) {
        visit(node, undefined, 0);
    }

    if (reviews >= 2) {
        found.add("Review");
    }

    return [...found].sort();
};

const evaluate = (input: LegalInput): RuleResult[] => {
    const pages = input.http.pages.filter((page) => isReadPage(page) && page.status === 200 && isHtml(page));
    const sources = new Set<string>();
    const urls: string[] = [];

    for (const page of pages) {
        const widget = vendorOnPage(page, REVIEW_WIDGETS)?.vendor;
        const found = [...structuredSources(page), ...(widget === undefined ? [] : [widget])];

        for (const name of found) {
            sources.add(name);
            urls.push(page.finalUrl);
        }
    }

    // A widget the browser saw on the start page counts too, when the page source does not show it.
    for (const host of input.hosts ?? []) {
        const vendor = matchHost(REVIEW_WIDGETS, host)?.vendor;

        if (vendor !== undefined) {
            sources.add(vendor);
            urls.push(startPage(input.http)?.finalUrl ?? input.http.origin);
        }
    }

    // The example is the first address in code-point order, so it does not change with the order the pages were read in. The result names that page, so a
    // check that did not read it does not take the question for settled.
    const [firstUrl] = sortedPages(urls);

    if (firstUrl !== undefined) {
        return [{ ...ask({ source: [...sources].sort().join(", "), url: truncateQuote(firstUrl) }), page: firstUrl }];
    }

    // Nothing found: that proves nothing when the start page could not be read, since the ratings may be on it.
    const gap = startGap(input.http);

    return gap === undefined ? [] : [gap];
};

const reviewsVerificationQuestionRule: RuleDefinition<LegalInput> = {
    basis: [uwg5b3, uwg2At6b],
    evaluate,
    fix: {
        change: {
            de: "Klären, ob und wie sichergestellt wird, dass die gezeigten Bewertungen von Personen stammen, die das Produkt oder die Leistung tatsächlich gekauft oder genutzt haben, zum Beispiel durch eine Einladung nach dem Kauf oder die Prüfung durch den Bewertungsdienst. Dann in der Nähe der Bewertungen oder auf einer verlinkten Seite in einem Satz sagen, ob und wie das geprüft wird, auch wenn nicht geprüft wird. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Find out whether and how it is ensured that the reviews shown come from people who actually bought or used the product or service, for example by an invitation after the purchase or a check by the review service. Then say in one sentence near the reviews or on a linked page whether and how that is checked, also if it is not checked. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "content",
        requiresHumanReview: true,
        verify: {
            de: "Nahe bei den Bewertungen oder auf einer von dort verlinkten Seite steht, ob und wie geprüft wird, dass die Bewertungen von Personen stammen, die das Produkt oder die Leistung tatsächlich genutzt oder gekauft haben.",
            en: "Near the reviews or on a page linked from there, it says whether and how it is checked that the reviews come from people who actually used or bought the product or service.",
        },
    },
    group: "legal-pages",
    id: "legal-reviews-verification-question",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Auf {url} enthält die Seite strukturierte Daten zu Bewertungen oder lädt das Widget eines Bewertungsdienstes ({source}). Macht ein Unternehmer Bewertungen von Verbrauchern zugänglich, gelten nach § 5b Abs. 3 UWG in Deutschland und nach § 2 Abs. 6b UWG in Österreich Informationen darüber, ob und wie er sicherstellt, dass die Bewertungen von Verbrauchern stammen, die die Ware oder Leistung tatsächlich genutzt oder erworben haben, als wesentlich. Die Prüfung erkennt Bewertungen nur an strukturierten Daten und an den Adressen einiger Bewertungsdienste. Ob die Bewertungen auf der Seite zu sehen sind, ob es Bewertungen von Verbrauchern über Waren oder Dienstleistungen sind, ob sie echt sind, ob der Betreiber sie selbst zugänglich macht und ob eine Aussage dazu an einer Stelle steht, die nicht gelesen wurde, kann die Prüfung nicht erkennen. Sagt die Seite, ob und wie geprüft wird, dass die Bewertungen von Verbrauchern stammen, die das Produkt oder die Leistung tatsächlich genutzt oder erworben haben?",
            recommendation: `Prüfen, ob die Seite bei den Bewertungen oder auf einer verlinkten Seite sagt, ob und wie die Herkunft der Bewertungen geprüft wird, und den Satz sonst ergänzen. ${KEYWORD_CHECK_SENTENCE.de}`,
            title: "Frage zur Prüfung von Kundenbewertungen",
        },
        en: {
            observation:
                "On {url} the page contains structured data about reviews or loads the widget of a review service ({source}). Where a business makes reviews by consumers available, § 5b(3) UWG in Germany and § 2(6b) UWG in Austria treat information about whether and how it ensures that the reviews come from consumers who actually used or bought the goods or service as material. The check recognises reviews only by structured data and by the addresses of some review services. It cannot tell whether the reviews are visible on the page, whether they are reviews by consumers of goods or services, whether they are genuine, whether the owner makes them available themselves, or whether a statement about it is in a place that was not read. Does the site say whether and how it is checked that the reviews come from consumers who actually used or bought the product or service?",
            recommendation: `Check whether the site says near the reviews or on a linked page whether and how the origin of the reviews is checked, and add the sentence if not. ${KEYWORD_CHECK_SENTENCE.en}`,
            title: "Question about how customer reviews are checked",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: "legal-reviews",
};

export default reviewsVerificationQuestionRule;
