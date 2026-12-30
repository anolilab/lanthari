import { truncateQuote } from "@/lib/site-check/message";
import { dsk, guarded, inPhase, notTested, readBannerButtons, STEP, uniqueBy } from "@/lib/site-check/rules/consent/shared";
import type { CapturedLink, ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";
import { LEGAL_REVIEW_SENTENCE } from "@/lib/site-check/rules/legal/notice";

/**
 * C08 of plan 003. The links to the imprint and the privacy policy that something else covers while the banner is
 * shown (the capture hit-tests them). A link counts as an imprint or privacy link by a word in its text or address.
 * When the page has no such link the rule does not apply, and when the capture did not hit-test any of them the check
 * could not run. The links are hit-tested when the page is read: a banner that was recognised but was not on screen in that
 * read covers nothing, so a clean result then would say nothing. It is `not-tested` when no link is covered and the read
 * shows no banner: no banner button of its own, and none that reads as accept or reject. A covered link is always reported.
 */

const LEGAL_WORD = /impressum|imprint|legal[- ]notice|datenschutz|privacy/i;

const isLegalLink = (link: CapturedLink): boolean => LEGAL_WORD.test(link.text) || LEGAL_WORD.test(link.href);

const evaluate = (capture: ConsentCapture): RuleResult[] => {
    const links = uniqueBy(
        inPhase(capture, "none", "first-load").flatMap((snapshot) => snapshot.links.filter((link) => isLegalLink(link))),
        (link) => link.href,
    );

    if (links.length === 0) {
        return notTested(capture, "no-legal-page").map((result) => {
            return { ...result, state: "not-applicable" };
        });
    }

    if (links.every((link) => link.isReachable === undefined)) {
        return notTested(capture, "unknown");
    }

    const covered = links.filter((link) => link.isReachable === false);

    if (covered.length === 0 && readBannerButtons(capture) === undefined) {
        return notTested(capture, "button-missing");
    }

    return covered.map((link): RuleResult => {
        return { state: "found", values: { href: truncateQuote(link.href), label: truncateQuote(link.text) } };
    });
};

const legalLinksCovered: RuleDefinition<ConsentCapture> = {
    basis: [dsk("Rz. 121")],
    evaluate: guarded({ banner: true, phases: [["none", "first-load"]], states: ["none"] }, evaluate),
    fix: {
        change: {
            de: "Position und Stil des Banners so ändern, dass er die Links zu Impressum und Datenschutzerklärung nicht überdeckt, oder die Links im Banner selbst anbieten. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Change the position and styles of the banner so that it does not cover the links to the imprint and the privacy policy, or offer the links in the banner itself. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "consent",
        requiresHumanReview: true,
        verify: {
            de: "Bei angezeigtem Banner lassen sich die Links zu Impressum und Datenschutzerklärung anklicken und führen zur jeweiligen Seite.",
            en: "While the banner is shown, the links to the imprint and the privacy policy can be clicked and lead to their pages.",
        },
    },
    group: "consent",
    id: "consent-legal-links-covered",
    kind: "measured",
    messages: {
        de: {
            observation: "Beim Anzeigen des Banners lag über dem Link `{label}` (`{href}`) etwas anderes, ein Klick darauf kam nicht an.",
            recommendation: `Den Banner so gestalten, dass Impressum und Datenschutzerklärung erreichbar bleiben. ${LEGAL_REVIEW_SENTENCE.de}`,
            title: "Ein Link zu Impressum oder Datenschutz ist vom Banner verdeckt",
        },
        en: {
            observation: "While the banner was shown, something else lay over the link `{label}` (`{href}`), so a click on it did not arrive.",
            recommendation: `Design the banner so that the imprint and the privacy policy stay reachable. ${LEGAL_REVIEW_SENTENCE.en}`,
            title: "A link to the imprint or privacy policy is covered by the banner",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.withdrawal,
};

export default legalLinksCovered;
