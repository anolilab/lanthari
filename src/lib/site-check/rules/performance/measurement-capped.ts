import type { PerformanceScan } from "@/lib/site-check/performance/types";
import { MEASUREMENT_REACH_BASIS, METHOD_NOTE } from "@/lib/site-check/rules/method-note";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * What the measurement kept of a page: the check keeps at most so many requests and files of one page and looks up at most so many
 * hosts, so a page that names a new host in every request cannot make the check do unbounded work. A page over one of the limits is
 * counted on, but not read in full: its bytes and files, and the requests to the hosts past the limit, are incomplete. One note for
 * each such page. It is not a finding: it says how far the numbers reach.
 */
const evaluate = (scan: PerformanceScan): RuleResult[] =>
    scan.pages.flatMap((page): RuleResult[] =>
        page.state === "measured" && page.isCapped === true ? [{ state: "not-tested", values: { reason: METHOD_NOTE, url: page.url } }] : [],
    );

const performanceMeasurementCapped: RuleDefinition<PerformanceScan> = {
    basis: MEASUREMENT_REACH_BASIS,
    evaluate,
    fix: {
        change: {
            de: "Die Seite im Browser mit geöffneten Entwicklerwerkzeugen laden und im Netzwerk-Tab ansehen, wie viele Anfragen sie macht und an wie viele verschiedene Hosts. Anfragen, die nicht für die erste Ansicht nötig sind, zusammenfassen oder später laden.",
            en: "Load the page in a browser with the developer tools open and look in the network tab at how many requests it makes and to how many different hosts. Combine requests that the first view does not need, or load them later.",
        },
        location: "process",
        verify: {
            de: "Die Anzahl der Anfragen und der Hosts der Seite ist von Hand gezählt und notiert.",
            en: "The number of requests and of hosts of the page is counted by hand and on record.",
        },
    },
    group: "performance",
    id: "performance-measurement-capped",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Seite `{url}` stellte mehr Anfragen oder fragte mehr verschiedene Hosts an, als die Messung auswertet. Die Messung zählte weiter, hat aber nicht alle Dateien erfasst. Die Größe der Seite und die Zahl ihrer Dateien sind deshalb unvollständig, und Anfragen an weitere Hosts wurden nicht gesendet.",
            recommendation: "Die Seite von Hand messen, zum Beispiel in den Entwicklertools des Browsers mit gedrosselter Verbindung.",
            title: "Die Messung hat eine Seite mit sehr vielen Anfragen nicht vollständig erfasst",
        },
        en: {
            observation:
                "The page `{url}` made more requests or asked for more different hosts than the measurement evaluates. The measurement went on counting but did not record every file. The size of the page and the number of its files are therefore incomplete, and requests to further hosts were not sent.",
            recommendation: "Measure the page by hand, for example in the developer tools of the browser with a throttled connection.",
            title: "The measurement did not record a page with very many requests in full",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "performance-load-time",
};

export default performanceMeasurementCapped;
