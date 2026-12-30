import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { INFORMATION_BASIS } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * A01, part 1: no page or terms section with the accessibility information was found. BFSG § 14 Abs. 1 Nr. 2 asks a
 * service provider to publish it (Anlage 3 Nr. 1), but whether the duty applies is the owner's question. The search is
 * by link text and words on the pages the scan read, so a miss is worded as not found by text search, never as proof
 * that nothing is published. A scan that did not run (`notRun`) holds no facts about the information, so it reports
 * nothing here: the scan that stands in for a missing run has an empty information and must not read as a finding.
 */

const a11yInfoPageMissing: RuleDefinition<AccessibilityScan> = {
    basis: [INFORMATION_BASIS],
    evaluate: (scan) =>
        scan.notRun === undefined && scan.information.kind === "none" ? [{ state: "not-found-by-text-search", values: { pages: scan.pages.length } }] : [],
    fix: {
        change: {
            de: "Prüfen, ob Informationen zur Barrierefreiheit veröffentlicht sein müssen. Falls ja, eine Seite anlegen, die die Dienstleistung, die Umsetzung der Anforderungen und die zuständige Marktüberwachungsbehörde nennt, und sie als `<a href>` im `<footer>` verlinken. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Check whether information on accessibility has to be published. If it does, create a page that describes the service, how it meets the requirements and the responsible market-surveillance authority, and link it as an `<a href>` in the `<footer>`. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Im `<footer>` jeder Seite steht ein Link auf die Seite, und sie nennt die Dienstleistung, die Umsetzung der Anforderungen und die Marktüberwachungsbehörde.",
            en: "The `<footer>` of every page holds a link to the page, and it names the service, how it meets the requirements and the market-surveillance authority.",
        },
    },
    group: "accessibility",
    id: "a11y-info-page-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf den gelesenen Seiten wurde per Textsuche weder ein Link zu einer Seite über Barrierefreiheit noch ein Abschnitt in den AGB gefunden, der Marktüberwachung erwähnt. Anzahl der gelesenen Seiten: {pages}.",
            recommendation:
                "Prüfen, ob Informationen zur Barrierefreiheit der Dienstleistung veröffentlicht sein müssen. Falls ja, eine Seite dafür anlegen, die Beschreibung der Dienstleistung, ihre Umsetzung der Anforderungen und die zuständige Marktüberwachungsbehörde nennt, und sie im Fuß der Seite verlinken.",
            title: "Keine Seite mit Informationen zur Barrierefreiheit gefunden",
        },
        en: {
            observation:
                "By text search, the pages that were read had neither a link to a page about accessibility nor a section in the terms that mentions market surveillance. Number of pages read: {pages}.",
            recommendation:
                "Check whether information on the accessibility of the service has to be published. If it does, create a page for it that describes the service, how it meets the requirements and which market-surveillance authority is responsible, and link it in the footer.",
            title: "No page with accessibility information was found",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "a11y-information-page",
};

export default a11yInfoPageMissing;
