import type { PerformanceScan } from "@/lib/site-check/performance/types";
import { BASIS, LIMITS, lowTier, perPage } from "@/lib/site-check/rules/performance/shared";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Scripts keep the page busy after it first shows content, so it answers taps late: over 200 milliseconds of blocking time is
 * low, over 600 medium, measured once in the lab with a processor four times slower than the check's own. The value of a single
 * lab load varies from run to run (see `notice.ts`), and it is not a measurement of real visitors, so it never reaches high.
 * Reported once per measured page.
 */

const performanceTbtHigh: RuleDefinition<PerformanceScan> = {
    basis: [BASIS],
    evaluate: (scan) =>
        perPage(
            scan,
            ({ tbt }) => (tbt === undefined ? undefined : lowTier(tbt, LIMITS.blocking)),
            ({ tbt }, url) => {
                return { milliseconds: tbt ?? 0, url };
            },
        ),
    fix: {
        change: {
            de: "Weniger JavaScript ausliefern und das, was nicht für die erste Ansicht nötig ist, später laden (`defer`, `async` oder erst nach einer Eingabe). Skripte von Dritten wie Chat, Tracking und Widgets prüfen und entfernen, was nicht gebraucht wird. Lange Aufgaben in kleine Teile zerlegen.",
            en: "Ship less JavaScript and load what the first view does not need later (`defer`, `async` or only after an interaction). Review third-party scripts such as chat, tracking and widgets and remove what is not needed. Split long tasks into small pieces.",
        },
        examples: [{ code: '<script src="/app.js" defer></script>', language: "html" }],
        location: "html",
        verify: {
            de: "In den Entwicklertools des Browsers mit einer Drosselung auf etwa 1,6 Mbit/s und 150 Millisekunden Latenz und gedrosselter Prozessorleistung messen: Die Blockierzeit liegt bei höchstens 200 Millisekunden.",
            en: "Measure in the developer tools of the browser with throttling set to about 1.6 Mbit/s and 150 milliseconds of latency and a throttled processor: the blocking time is at most 200 milliseconds.",
        },
    },
    group: "performance",
    id: "performance-tbt-high",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Auf der Seite `{url}` war der Browser in einer einzelnen Labormessung nach der ersten Anzeige insgesamt {milliseconds} Millisekunden durch lange Aufgaben blockiert (bei jeder Aufgabe über 50 Millisekunden zählt der Teil darüber). Gemessen wurde einmal, mit einem auf ein Viertel gedrosselten Prozessor des Prüfrechners und einer Leitung wie langsames 4G, nicht auf einem echten Handy und nicht bei Besuchern. Der Wert schwankt von Messung zu Messung. Als Richtwert gilt bis 200 Millisekunden als gut, über 600 Millisekunden als schlecht.",
            recommendation:
                "Den Wert in den Entwicklertools des Browsers mit gedrosseltem Prozessor mehrfach nachmessen. Bleibt er hoch, weniger und später JavaScript laden und Skripte von Dritten prüfen.",
            title: "In der Labormessung halten Skripte die Seite lange beschäftigt",
        },
        en: {
            observation:
                "On the page `{url}`, in a single lab measurement, long tasks blocked the browser for {milliseconds} milliseconds in total after the page first showed content (for each task over 50 milliseconds, the part beyond that counts). It was measured once, with the check machine's processor slowed to a quarter and a connection like slow 4G, not on a real phone and not with visitors. The value varies from one measurement to the next. As a rule of thumb, up to 200 milliseconds is good, over 600 milliseconds is poor.",
            recommendation:
                "Measure the value again several times in the developer tools of the browser with a throttled processor. If it stays high, load less JavaScript and load it later, and review third-party scripts.",
            title: "In the lab measurement scripts keep the page busy for a long time",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "performance-load-time",
};

export default performanceTbtHigh;
