import { truncateQuote } from "@/lib/site-check/message";
import { dsgvo, dsk, guarded, requestsOf, STEP } from "@/lib/site-check/rules/consent/shared";
import type { CapturedRequest, ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";
import { LEGAL_REVIEW_SENTENCE } from "@/lib/site-check/rules/legal/notice";

/**
 * C02 of plan 003. Third-party hosts the browser contacted before any click, one result per host with the number of
 * requests and the resource types. The capture has no flag for requests that belong to the consent tool itself, so a
 * hosted consent tool shows up here too (a request for a capture field is in the final message of the builder).
 */
const evaluate = (capture: ConsentCapture): RuleResult[] => {
    const byHost = new Map<string, CapturedRequest[]>();

    for (const request of requestsOf(capture, "none", "first-load")) {
        if (request.party === "third" && !request.aborted) {
            byHost.set(request.host, [...(byHost.get(request.host) ?? []), request]);
        }
    }

    return [...byHost].map(([host, requests]): RuleResult => {
        return {
            state: "found",
            values: {
                count: requests.length,
                host: truncateQuote(host),
                types: [...new Set(requests.map((request) => request.resourceType))].join(", "),
            },
        };
    });
};

const thirdPartyBeforeClick: RuleDefinition<ConsentCapture> = {
    basis: [dsk("Rz. 121"), dsgvo("Art. 6 Abs. 1")],
    evaluate: guarded({ phases: [["none", "first-load"]], states: ["none"] }, evaluate),
    fix: {
        change: {
            de: "Braucht die Verbindung eine Einwilligung, das Skript, den `<iframe>` oder das Bild, das den Host lädt, erst nach der Zustimmung in die Seite einsetzen. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "If the connection needs consent, insert the script, `<iframe>` or image that loads the host into the page only after consent is given. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "consent",
        requiresHumanReview: true,
        verify: {
            de: "Im Netzwerk-Tab gibt es vor einem Klick im Banner keine Anfrage an den Host, nach der Zustimmung erscheint sie.",
            en: "The network tab shows no request to the host before any click in the banner, and it appears after consent.",
        },
    },
    group: "consent",
    id: "consent-third-party-before-click",
    kind: "measured",
    messages: {
        de: {
            observation: "Vor jedem Klick im Banner hat der Browser `{host}` kontaktiert, {count} Anfragen vom Typ `{types}`.",
            recommendation: `Prüfen, ob die Verbindung zu diesem Anbieter eine Einwilligung braucht. Wenn ja, sie erst nach der Zustimmung aufbauen. ${LEGAL_REVIEW_SENTENCE.de}`,
            title: "Vor jedem Klick wird ein fremder Server kontaktiert",
        },
        en: {
            observation: "Before any click in the banner, the browser contacted `{host}`, {count} requests of type `{types}`.",
            recommendation: `Check whether the connection to this provider needs consent. If it does, open it only after consent is given. ${LEGAL_REVIEW_SENTENCE.en}`,
            title: "A third-party server is contacted before any click",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.beforeClick,
};

export default thirdPartyBeforeClick;
