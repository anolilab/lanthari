import { COOKIE_STEP_KEY, cookieProblem, mdn, named, specification } from "@/lib/site-check/rules/cookies/shared";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * `SameSite=None` without `Secure`: the specification tells browsers to ignore such a cookie, whatever the protocol. It therefore never
 * reaches the browser's cookie store and is read from the start page's `Set-Cookie` lines. Reported only when the browser really holds no
 * cookie of that name, so a server that sends the cookie a second time in the right form is left alone.
 */
const cookieSameSiteNoneInsecure: RuleDefinition<ConsentCapture> = {
    basis: [
        specification(
            "section Storage Model (a cookie with SameSite None is ignored unless it is Secure)",
            "Abschnitt zum Speichermodell (ein Cookie mit SameSite None wird ohne Secure ignoriert)",
        ),
        mdn("SameSite attribute", "Attribut SameSite"),
    ],
    evaluate: cookieProblem(({ sentByServer, stored }) =>
        named(sentByServer.filter((cookie) => cookie.sameSiteNone && !cookie.secure && !stored.has(cookie.name))),
    ),
    fix: {
        change: {
            de: "Im `Set-Cookie` des Servers `Secure` neben `SameSite=None` setzen. Wird das Cookie nur auf der eigenen Website gebraucht, reicht `SameSite=Lax`.",
            en: "In the server's `Set-Cookie`, set `Secure` next to `SameSite=None`. If the cookie is only needed on the website itself, `SameSite=Lax` is enough.",
        },
        examples: [{ code: "Set-Cookie: name=value; Path=/; SameSite=None; Secure", language: "http" }],
        location: "server",
        verify: {
            de: "Nach dem Neuladen steht das Cookie in den Entwicklertools des Browsers unter Anwendung, Cookies, und im Reiter Netzwerk trägt sein `Set-Cookie` keine Warnung.",
            en: "After a reload the cookie is listed in the developer tools of the browser under Application, Cookies, and its `Set-Cookie` in the Network tab carries no warning.",
        },
    },
    group: "technical",
    id: "technical-cookie-samesite-none-insecure",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Startseite setzt das Cookie `{name}` mit `SameSite=None` ohne `Secure`. Der Browser der Prüfung hat es verworfen, wie es die Cookie-Spezifikation vorsieht.",
            recommendation:
                "Das Attribut `Secure` zusammen mit `SameSite=None` setzen, oder einen anderen `SameSite`-Wert wählen, wenn das Cookie nicht seitenübergreifend gebraucht wird.",
            title: "Ein Cookie mit SameSite=None wird vom Browser verworfen",
        },
        en: {
            observation:
                "The start page sets the cookie `{name}` with `SameSite=None` and without `Secure`. The browser of the check discarded it, as the cookie specification provides.",
            recommendation: "Set `Secure` together with `SameSite=None`, or choose another `SameSite` value if the cookie is not needed across sites.",
            title: "A cookie with SameSite=None is discarded by the browser",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: COOKIE_STEP_KEY,
};

export default cookieSameSiteNoneInsecure;
