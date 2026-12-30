import { truncateQuote } from "@/lib/site-check/message";
import isSessionLikeName from "@/lib/site-check/rules/cookies/session-name";
import type { CookieFacts } from "@/lib/site-check/rules/cookies/shared";
import { COOKIE_STEP_KEY, cookieProblem, isHttps, mdn, specification } from "@/lib/site-check/rules/cookies/shared";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * The site's own cookies without `Secure` although the page is served over https: the browser may also send them over an unencrypted
 * connection. One result for the site, with the number and one name in plain text, so the finding keeps its anchor when a cookie is added.
 * Low, because such a cookie is often a counter or a setting; medium when one the server sets looks like a session or login cookie.
 */
const evaluate = ({ own, sentByServer }: CookieFacts): RuleResult[] => {
    const without = own.filter((cookie) => !cookie.secure);
    const fromServer = new Set(sentByServer.map((cookie) => cookie.name));
    const session = without.find((cookie) => fromServer.has(cookie.name) && isSessionLikeName(cookie.name));
    const example = session ?? without[0];

    return example === undefined
        ? []
        : [{ ...(session !== undefined && { severity: "medium" }), state: "found", values: { count: without.length, name: truncateQuote(example.name) } }];
};

const cookieSecureMissing: RuleDefinition<ConsentCapture> = {
    basis: [specification("section The Secure Attribute", "Abschnitt zum Attribut Secure"), mdn("Secure attribute", "Attribut Secure")],
    evaluate: (capture) => cookieProblem((facts) => (isHttps(capture) ? evaluate(facts) : []))(capture),
    fix: {
        change: {
            de: "Das Attribut `Secure` dort ergänzen, wo das Cookie gesetzt wird, also im `Set-Cookie` des Servers, in `document.cookie` des Skripts oder in den Cookie-Einstellungen des eingebundenen Werkzeugs.",
            en: "Add the `Secure` attribute where the cookie is set: in the server's `Set-Cookie`, in the script's `document.cookie` or in the cookie settings of the embedded tool.",
        },
        examples: [{ code: "Set-Cookie: name=value; Path=/; Secure; SameSite=Lax", language: "http" }],
        location: "server",
        verify: {
            de: "In den Entwicklertools des Browsers unter Anwendung, Cookies ist in der Spalte Secure bei jedem Cookie der Website ein Haken.",
            en: "In the developer tools of the browser, under Application, Cookies, the Secure column is ticked for every cookie of the website.",
        },
    },
    group: "technical",
    id: "technical-cookie-secure-missing",
    kind: "measured",
    messages: {
        de: {
            observation:
                "{count:Ein eigenes Cookie|Eigene Cookies} der Website {count:hat|haben} kein `Secure`-Attribut (Anzahl {count}), obwohl die Seite über https ausgeliefert wird. {count:Es ist|Eines davon ist} {name}. Der Browser darf {count:es|sie} damit auch über eine unverschlüsselte Verbindung senden.",
            recommendation: "Beim Setzen der Cookies das Attribut `Secure` ergänzen. Dann sendet der Browser sie nur über verschlüsselte Verbindungen.",
            title: "Eigene Cookies ohne Secure-Attribut",
        },
        en: {
            observation:
                "{count:One cookie|Cookies} of the website {count:has|have} no `Secure` attribute (number {count}) although the page is served over https. {count:It is|One of them is} {name}. The browser may therefore send {count:it|them} over an unencrypted connection as well.",
            recommendation: "Add the `Secure` attribute when the cookies are set. The browser then sends them only over encrypted connections.",
            title: "Own cookies without the Secure attribute",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: COOKIE_STEP_KEY,
};

export default cookieSecureMissing;
