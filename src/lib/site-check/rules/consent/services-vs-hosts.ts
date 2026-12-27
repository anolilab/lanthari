import { truncateQuote } from "@/lib/site-check/message";
import { dsk, guarded, requestsOf, startPageText, STEP, thirdPartyHosts } from "@/lib/site-check/rules/consent/shared";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";
import { LEGAL_REVIEW_SENTENCE } from "@/lib/site-check/rules/legal/notice";

/**
 * C13 of plan 003. A third-party host contacted before any click whose name does not appear in the text the page
 * shows. The capture holds neither the banner's list of services nor the privacy policy, so the rule searches the
 * visible text of the page (scripts, styles and tags removed) plus the text of its links and buttons for the host's
 * name (with spaces, hyphens and punctuation left out on both sides, so Vendor Example matches vendor-example), and the result is `not-found-by-text-search`, never a statement that a service is missing from the policy. A
 * banner that builds its list with a script will not show it in the page source, so this is a rough comparison (a
 * request for the banner's service list and the policy text is in the final message of the builder). A banner that was recognised but
 * not read is `not-tested`.
 */

const WWW = /^www\./;
const NOT_ALPHANUMERIC = /[^\p{L}\p{N}]+/gu;

const squash = (text: string): string => text.toLowerCase().replaceAll(NOT_ALPHANUMERIC, "");

/** The label before the public suffix, a rough guess: `cdn.vendor.com` gives `vendor`, `shop.vendor.co.uk` gives `vendor`. */
const nameOf = (host: string): string => {
    const parts = host.toLowerCase().replace(WWW, "").split(".");
    const second = parts.at(-2) ?? "";

    return parts.length >= 3 && second.length <= 3 ? (parts.at(-3) ?? second) : second;
};

// A banner that was recognised but not read has no text the page's own could be compared with: not tested, not "not found" (`bannerRead`).
const evaluate = (capture: ConsentCapture): RuleResult[] => {
    const text = squash(startPageText(capture));

    return thirdPartyHosts(requestsOf(capture, "none", "first-load"))
        .map((host) => {
            return { host, name: nameOf(host) };
        })
        .filter(({ name }) => squash(name).length >= 3 && !text.includes(squash(name)))
        .map(({ host, name }): RuleResult => {
            return { state: "not-found-by-text-search", values: { host: truncateQuote(host), name: truncateQuote(name) } };
        });
};

const servicesVsHosts: RuleDefinition<ConsentCapture> = {
    basis: [dsk("Rz. 40")],
    evaluate: guarded({ banner: true, bannerRead: true, phases: [["none", "first-load"]], states: ["none"] }, evaluate),
    fix: {
        change: {
            de: "Banner und Datenschutzerklärung daraufhin prüfen, ob sie den Anbieter dieses Hosts nennen und beschreiben, was die Seite tatsächlich lädt. Fehlt er, die Texte anpassen oder die Verbindung entfernen, falls sie nicht gewollt ist. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Check whether the banner and the privacy policy name the provider of this host and describe what the page actually loads. If it is missing, change the texts or remove the connection if it is not wanted. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Banner und Datenschutzerklärung nennen den Anbieter mit Namen, und ihre Angaben stimmen mit den Anfragen im Netzwerk-Tab vor einem Klick überein.",
            en: "The banner and the privacy policy name the provider, and what they say matches the requests in the network tab before any click.",
        },
    },
    group: "consent",
    id: "consent-services-vs-hosts",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Der Browser hat vor jedem Klick `{host}` kontaktiert. Der Name `{name}` kam im Text der Seite nicht vor. Banner und Datenschutzerklärung selbst wurden nicht gelesen, es wurde nur im Text der Seite gesucht.",
            recommendation: `Prüfen, ob Banner und Datenschutzerklärung diesen Anbieter nennen und dasselbe sagen wie die Seite tatsächlich tut. ${LEGAL_REVIEW_SENTENCE.de}`,
            title: "Ein gemessener Anbieter taucht im Text der Seite nicht auf",
        },
        en: {
            observation:
                "Before any click the browser contacted `{host}`. The name `{name}` did not appear in the text of the page. The banner and the privacy policy themselves were not read, only the text of the page was searched.",
            recommendation: `Check whether the banner and the privacy policy name this provider and say the same as what the page actually does. ${LEGAL_REVIEW_SENTENCE.en}`,
            title: "A measured provider does not appear in the text of the page",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: STEP.policyMatch,
};

export default servicesVsHosts;
