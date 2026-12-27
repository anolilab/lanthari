import { BEFORE_CHOICE_BASIS, closing, CONNECTION_SENTENCE, EXCEPTION_SENTENCE, TKG_CONSENT_SENTENCE } from "@/lib/site-check/rules/consent/austria";
import { STEP } from "@/lib/site-check/rules/consent/shared";
import thirdPartyBeforeClick from "@/lib/site-check/rules/consent/third-party-before-click";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition } from "@/lib/site-check/types";

/** The Austrian counterpart of `consent-third-party-before-click`: the same detection (third-party hosts contacted before any click), with the basis TKG 2021 § 165 Abs. 3. */
const thirdPartyBeforeChoiceAt: RuleDefinition<ConsentCapture> = {
    basis: BEFORE_CHOICE_BASIS,
    evaluate: thirdPartyBeforeClick.evaluate,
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
    id: "consent-third-party-before-choice-at",
    kind: "measured",
    messages: {
        de: {
            observation: `Vor jeder Entscheidung im Banner hat der Browser \`{host}\` kontaktiert, {count} Anfragen vom Typ \`{types}\`. ${TKG_CONSENT_SENTENCE.de}`,
            recommendation: `Prüfen, ob die Verbindung zu diesem Anbieter eine Einwilligung braucht. Wenn ja, sie erst nach der Zustimmung aufbauen. ${EXCEPTION_SENTENCE.de} ${CONNECTION_SENTENCE.de} ${closing("de")}`,
            title: "Vor jeder Entscheidung im Banner wird ein fremder Server kontaktiert",
        },
        en: {
            observation: `Before any choice in the banner, the browser contacted \`{host}\`, {count} requests of type \`{types}\`. ${TKG_CONSENT_SENTENCE.en}`,
            recommendation: `Check whether the connection to this provider needs consent. If it does, open it only after consent is given. ${EXCEPTION_SENTENCE.en} ${CONNECTION_SENTENCE.en} ${closing("en")}`,
            title: "A third-party server is contacted before any choice in the banner",
        },
    },
    needsLegalReview: true,
    onlyIn: ["at"],
    severity: "medium",
    stepKey: STEP.beforeClick,
};

export default thirdPartyBeforeChoiceAt;
