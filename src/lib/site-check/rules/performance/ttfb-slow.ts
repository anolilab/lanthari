import type { PerformanceScan } from "@/lib/site-check/performance/types";
import { BASIS, LIMITS, lowTier, perPage } from "@/lib/site-check/rules/performance/shared";
import type { RuleDefinition } from "@/lib/site-check/types";

/** The server answers late: over 800 milliseconds until the first byte is slow, over 1.8 seconds very slow. Reported once per measured page. */

const performanceTtfbSlow: RuleDefinition<PerformanceScan> = {
    basis: [BASIS],
    evaluate: (scan) =>
        perPage(
            scan,
            ({ ttfb }) => (ttfb === undefined ? undefined : lowTier(ttfb, LIMITS.responseStart)),
            ({ ttfb }, url) => {
                return { milliseconds: ttfb ?? 0, url };
            },
        ),
    fix: {
        change: {
            de: "Die Antwortzeit des Servers verkürzen: Seiten zwischenspeichern (Server- oder CDN-Cache), langsame Datenbankabfragen und Plugins prüfen, Weiterleitungen vor der Seite vermeiden und einen schnelleren Tarif oder Standort in Erwägung ziehen.",
            en: "Shorten the response time of the server: cache pages (server or CDN cache), review slow database queries and plugins, avoid redirects in front of the page and consider a faster plan or location.",
        },
        location: "server",
        verify: {
            de: "In den Entwicklertools des Browsers im Reiter Netzwerk steht bei der Seite unter Wartezeit höchstens 800 Millisekunden.",
            en: "In the developer tools of the browser, in the Network tab, the waiting time of the page is at most 800 milliseconds.",
        },
    },
    group: "performance",
    id: "performance-ttfb-slow",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Seite `{url}` liefert das erste Byte erst nach {milliseconds} Millisekunden. Gemessen wurde wie auf einem Mittelklasse-Handy über langsames 4G, Weiterleitungen eingerechnet. Bis 800 Millisekunden gilt als gut, über 1,8 Sekunden als schlecht.",
            recommendation: "Die Antwortzeit des Servers verkürzen, etwa durch Zwischenspeichern, und Weiterleitungen vor der Seite vermeiden.",
            title: "Der Server antwortet spät",
        },
        en: {
            observation:
                "The page `{url}` delivers its first byte only after {milliseconds} milliseconds. It was measured as on a mid-range phone over slow 4G, redirects included. Up to 800 milliseconds is good, over 1.8 seconds is poor.",
            recommendation: "Shorten the response time of the server, for example by caching, and avoid redirects in front of the page.",
            title: "The server answers late",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "performance-load-time",
};

export default performanceTtfbSlow;
