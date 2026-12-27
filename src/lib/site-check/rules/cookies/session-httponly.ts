import isSessionLikeName from "@/lib/site-check/rules/cookies/session-name";
import { COOKIE_STEP_KEY, cookieProblem, mdn, named, specification } from "@/lib/site-check/rules/cookies/shared";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Heuristic: the start page's response sets a cookie whose name looks like a session or login cookie, without `HttpOnly`. A finding is a
 * question for the site owner, not proof. Only cookies of the response are read: one a script writes can never have the attribute, so the
 * session cookies of analytics, chat and payment scripts are not reported.
 */
const cookieSessionHttpOnly: RuleDefinition<ConsentCapture> = {
    basis: [
        specification("section The HttpOnly Attribute", "Abschnitt zum Attribut HttpOnly"),
        mdn("HttpOnly attribute (cookies that persist user sessions should have it)", "Attribut HttpOnly (Cookies, die eine Sitzung tragen, sollten es haben)"),
    ],
    evaluate: cookieProblem(({ sentByServer }) => named(sentByServer.filter((cookie) => !cookie.httpOnly && isSessionLikeName(cookie.name)))),
    fix: {
        change: {
            de: "Im `Set-Cookie` des Servers `HttpOnly` ergänzen, meist in den Sitzungseinstellungen der Anwendung. Liest ein eigenes Skript das Cookie, muss es den Wert vorher auf anderem Weg bekommen.",
            en: "Add `HttpOnly` to the server's `Set-Cookie`, usually in the application's session settings. If one of your own scripts reads the cookie, it must get the value another way first.",
        },
        examples: [{ code: "Set-Cookie: name=value; Path=/; Secure; HttpOnly; SameSite=Lax", language: "http" }],
        location: "server",
        verify: {
            de: "In den Entwicklertools des Browsers unter Anwendung, Cookies ist in der Spalte HttpOnly bei diesem Cookie ein Haken, und die Anmeldung funktioniert weiter.",
            en: "In the developer tools of the browser, under Application, Cookies, the HttpOnly column is ticked for this cookie, and signing in still works.",
        },
    },
    group: "technical",
    id: "technical-cookie-session-httponly",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Der Name des Cookies `{name}`, das die Startseite setzt, sieht nach einem Sitzungs- oder Anmelde-Cookie aus. Es hat kein `HttpOnly`-Attribut, Skripte auf der Seite können es also lesen.",
            recommendation:
                "Prüfen, ob das Cookie eine Sitzung oder eine Anmeldung trägt. Wenn ja, `HttpOnly` setzen, sofern kein eigenes Skript es lesen muss.",
            title: "Ein Cookie, das nach Sitzung oder Anmeldung aussieht, hat kein HttpOnly-Attribut",
        },
        en: {
            observation:
                "The name of the cookie `{name}`, which the start page sets, looks like a session or login cookie. It has no `HttpOnly` attribute, so scripts on the page can read it.",
            recommendation: "Check whether the cookie carries a session or a login. If it does, set `HttpOnly` unless one of your own scripts has to read it.",
            title: "A cookie that looks like a session or login cookie has no HttpOnly attribute",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: COOKIE_STEP_KEY,
};

export default cookieSessionHttpOnly;
