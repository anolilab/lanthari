import { truncateQuote } from "@/lib/site-check/message";
import { dsgvo, dsk, guarded, notTested, snapshotsOf, STEP } from "@/lib/site-check/rules/consent/shared";
import type { ConsentCapture, PageSnapshot } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";
import { LEGAL_REVIEW_SENTENCE } from "@/lib/site-check/rules/legal/notice";

/**
 * C09 of plan 003. Whether a control to change or withdraw the choice is on each page after the choice was made. It
 * looks at the pages captured after accepting (not the first load, where the banner itself is the control) and reads
 * the text of links and buttons for a short list of German and English phrases such as „Cookie-Einstellungen“. This is
 * a text search, so a page without a match is reported as `not-found-by-text-search` and not as missing. The capture
 * does not count the clicks to reach the control (a request for a capture field is in the final message).
 */

const WITHDRAWAL_TEXT: ReadonlyArray<RegExp> = [
    /cookie[- ]?(?:einstellung|settings|präferenz|preferences)/i,
    /(?:datenschutz|privatsphäre)[- ]?einstellung|privacy settings/i,
    /einwilligung(?:en)? (?:widerrufen|ändern|verwalten)|cookies? verwalten/i,
    /(?:manage|change|withdraw) (?:your )?(?:cookie|consent)|consent (?:settings|preferences)/i,
];

const isWithdrawalText = (text: string): boolean => WITHDRAWAL_TEXT.some((pattern) => pattern.test(text));

const hasControl = (snapshot: PageSnapshot): boolean =>
    snapshot.links.some((link) => isWithdrawalText(link.text)) || snapshot.buttons.some((button) => isWithdrawalText(button.text));

const evaluate = (capture: ConsentCapture): RuleResult[] => {
    const afterChoice = snapshotsOf(capture, "accept").filter((snapshot) => snapshot.phase !== "first-load");

    if (afterChoice.length === 0) {
        return notTested(capture, "unknown");
    }

    const pages = new Map<string, boolean>();

    for (const snapshot of afterChoice) {
        pages.set(snapshot.url, (pages.get(snapshot.url) ?? false) || hasControl(snapshot));
    }

    return [...pages]
        .filter(([, found]) => !found)
        .map(([url]): RuleResult => {
            return { state: "not-found-by-text-search", values: { url: truncateQuote(url) } };
        });
};

const withdrawalControl: RuleDefinition<ConsentCapture> = {
    basis: [dsgvo("Art. 7 Abs. 3"), dsk("Rz. 61-62")],
    evaluate: guarded({ banner: true, states: ["accept"] }, evaluate),
    fix: {
        change: {
            de: "Auf jeder Seite, etwa im `<footer>`, einen dauerhaft sichtbaren Link oder eine Schaltfläche mit Text wie `Cookie-Einstellungen` anbieten, die den Banner wieder öffnet und die Auswahl änderbar macht. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "On every page, for example in the `<footer>`, offer a permanently visible link or button with text such as `Cookie settings` that reopens the banner and lets visitors change their choice. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "consent",
        requiresHumanReview: true,
        verify: {
            de: "Auf jeder Seite ist nach der Zustimmung ein Link oder eine Schaltfläche mit Text wie `Cookie-Einstellungen` sichtbar, und ein Klick darauf öffnet die Auswahl.",
            en: "On every page after consent, a link or button with text such as `Cookie settings` is visible, and clicking it opens the choice.",
        },
    },
    group: "consent",
    id: "consent-withdrawal-control",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Auf `{url}` wurde nach der Zustimmung kein Link und keine Schaltfläche gefunden, deren Text nach Cookie-Einstellungen oder dem Widerruf der Einwilligung klingt. Gesucht wurde nach einer kurzen Liste von Wörtern.",
            recommendation: `Auf jeder Seite einen dauerhaft sichtbaren Link oder ein Symbol anbieten, mit dem sich die Auswahl ändern lässt. ${LEGAL_REVIEW_SENTENCE.de}`,
            title: "Eine dauerhafte Möglichkeit zum Widerruf wurde nicht gefunden",
        },
        en: {
            observation:
                "On `{url}`, after consent was given, no link or button was found whose text sounds like cookie settings or withdrawing consent. A short list of words was searched.",
            recommendation: `Offer a permanently visible link or icon on every page that lets visitors change their choice. ${LEGAL_REVIEW_SENTENCE.en}`,
            title: "A permanent way to withdraw consent was not found",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.withdrawal,
};

export default withdrawalControl;
