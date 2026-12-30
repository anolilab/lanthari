import { acceptGap, COOKIE_STEP_KEY, factsOf, isHttps, mdn, specification } from "@/lib/site-check/rules/cookies/shared";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * The positive observation: on an https site every cookie of the site itself has `Secure`. No cookie says nothing, so it gives no result, and
 * neither does a check that missed the cookies set after accepting: `technical-cookie-secure-missing` says that it was not tested in full.
 */
const evaluate = (capture: ConsentCapture): RuleResult[] => {
    const { own } = factsOf(capture);

    return isHttps(capture) && acceptGap(capture) === undefined && own.length > 0 && own.every((cookie) => cookie.secure)
        ? [{ severity: "ok", state: "ok", values: { count: own.length } }]
        : [];
};

const cookieSecureAll: RuleDefinition<ConsentCapture> = {
    basis: [specification("section The Secure Attribute", "Abschnitt zum Attribut Secure"), mdn("Secure attribute", "Attribut Secure")],
    evaluate,
    group: "technical",
    id: "technical-cookie-secure-all",
    kind: "measured",
    messages: {
        de: {
            observation: "Alle eigenen Cookies der Website, die auf der Startseite gesetzt wurden, haben das Attribut `Secure` (Anzahl {count}).",
            recommendation: "Nichts zu ändern. Neue Cookies sollten das Attribut ebenfalls tragen.",
            title: "Alle eigenen Cookies haben das Secure-Attribut",
        },
        en: {
            observation: "All of the website's own cookies that were set on the start page have the `Secure` attribute (number {count}).",
            recommendation: "Nothing to change. New cookies should carry the attribute as well.",
            title: "All own cookies have the Secure attribute",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: COOKIE_STEP_KEY,
};

export default cookieSecureAll;
