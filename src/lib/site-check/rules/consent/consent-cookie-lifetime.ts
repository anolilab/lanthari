import { truncateQuote } from "@/lib/site-check/message";
import { cookiesOf, dsk, expiryOf, guarded, isIdShaped, STEP, uniqueBy } from "@/lib/site-check/rules/consent/shared";
import type { CapturedCookie, CapturePhase, ConsentCapture, ConsentState } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";
import { LEGAL_REVIEW_SENTENCE } from "@/lib/site-check/rules/legal/notice";

/**
 * C11 of plan 003. A cookie of the consent tool that lasts beyond the visit and holds a value shaped like an
 * identifier, as it is after accepting or rejecting, in any phase of the capture. The DSK says the proof of consent needs no long-lived identifier
 * cookie (Rz. 84) and sees such a cookie as not needed (Rz. 81); it sets no limit for the lifetime (Rz. 63), so the
 * rule reports the expiry day the browser gave and never a count of days. The value is not returned, only its shape.
 */

const STATES: ReadonlyArray<ConsentState> = ["accept", "reject"];
const PHASES: ReadonlyArray<CapturePhase> = ["first-load", "after-click", "after-reload"];

const evaluate = (capture: ConsentCapture): RuleResult[] =>
    uniqueBy(
        STATES.flatMap((state) => PHASES.flatMap((phase) => cookiesOf(capture, state, phase))),
        (cookie: CapturedCookie) => `${cookie.domain}|${cookie.name}`,
    )
        .filter((cookie) => cookie.belongsToConsentTool && expiryOf(cookie) !== "session" && isIdShaped(cookie.value))
        .map((cookie): RuleResult => {
            return { state: "found", values: { domain: truncateQuote(cookie.domain), expires: expiryOf(cookie), name: truncateQuote(cookie.name) } };
        });

const consentCookieLifetime: RuleDefinition<ConsentCapture> = {
    basis: [dsk("Rz. 81, 84, 63")],
    evaluate: guarded({ states: ["accept", "reject"] }, evaluate),
    fix: {
        change: {
            de: "Im Cookie des Banners statt einer Kennung eine Angabe ohne Personenbezug speichern, etwa die gewählte Sprache, und prüfen, ob die Laufzeit im `Set-Cookie` oder in `document.cookie` kürzer sein kann. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the banner's cookie, store a non-identifying detail such as the chosen language instead of an identifier, and check whether the lifetime in `Set-Cookie` or `document.cookie` can be shorter. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "consent",
        requiresHumanReview: true,
        verify: {
            de: "Der Wert des Cookies des Banners ist keine eindeutige Kennung, und die Laufzeit in den Entwicklerwerkzeugen unter Cookies entspricht der getroffenen Entscheidung.",
            en: "The value of the banner's cookie is not a unique identifier, and the lifetime shown in the developer tools under cookies matches the decision taken.",
        },
    },
    group: "consent",
    id: "consent-cookie-lifetime",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Das Cookie `{name}` von `{domain}` gehört zum Banner, läuft erst am `{expires}` ab und enthält einen Wert, der wie eine Kennung aufgebaut ist.",
            recommendation: `Prüfen, ob für die Speicherung der Auswahl eine Kennung nötig ist. Eine Angabe ohne Personenbezug wie die gewählte Sprache reicht oft aus. Die Orientierungshilfe nennt keine Höchstdauer. ${LEGAL_REVIEW_SENTENCE.de}`,
            title: "Das Cookie des Banners enthält eine Kennung und bleibt lange erhalten",
        },
        en: {
            observation:
                "The cookie `{name}` from `{domain}` belongs to the banner, expires on `{expires}` and holds a value that is shaped like an identifier.",
            recommendation: `Check whether an identifier is needed to remember the choice. A non-identifying detail such as the chosen language is often enough. The guidance sets no maximum duration. ${LEGAL_REVIEW_SENTENCE.en}`,
            title: "The banner's cookie holds an identifier and lasts long",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: STEP.withdrawal,
};

export default consentCookieLifetime;
