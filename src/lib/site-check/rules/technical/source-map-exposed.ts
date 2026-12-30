import type { HttpScan } from "@/lib/site-check/http-types";
import { notTestedResult } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * A source map reachable in production for a same-origin script. It can reveal original source files, comments and
 * structure. Low: a disclosure hint, not a credential and not a defect on its own.
 */

const sourceMapExposed: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            readOn: "2026-12-29",
            reference: "MDN, Source map",
            referenceDe: "MDN, Source map",
            url: "https://developer.mozilla.org/en-US/docs/Glossary/Source_map",
        },
    ],
    evaluate: (scan) => {
        const probe = scan.scriptScan;

        if (probe === undefined) {
            return [];
        }

        if ("reason" in probe) {
            return [notTestedResult([scan.origin], probe.reason)];
        }

        return [
            ...probe.sourceMaps.map((entry) => ({ state: "found" as const, values: { map: entry.map, script: entry.script } })),
            ...(probe.mapNotTested ?? []).map((entry) => notTestedResult([entry.path], entry.reason)),
        ];
    },
    fix: {
        change: {
            de: "Im Produktions-Build keine Source Maps ausliefern und `sourceMappingURL`-Kommentare entfernen oder die Map-Adressen am Webserver sperren. Wenn Maps für die Fehlersuche nötig sind, nur geschützt bereitstellen und ohne `sourcesContent` erzeugen.",
            en: "Do not ship source maps in the production build and remove `sourceMappingURL` comments or block the map addresses on the web server. If maps are needed for debugging, serve them only behind access control and build them without `sourcesContent`.",
        },
        location: "server",
        verify: {
            de: "Die genannte Map-Adresse antwortet nicht mehr mit einer gültigen Source Map, und die Skripte enthalten keinen `sourceMappingURL`-Hinweis mehr auf eine erreichbare Map.",
            en: "The named map address no longer answers with a valid source map, and the scripts no longer contain a `sourceMappingURL` hint pointing to a reachable map.",
        },
    },
    group: "technical",
    id: "technical-source-map-exposed",
    kind: "measured",
    messages: {
        de: {
            observation: "Die Source Map `{map}` des Skripts `{script}` ist öffentlich abrufbar und legt die ursprünglichen Quelldateien offen.",
            recommendation: "Source Maps nicht in Produktion ausliefern oder die Map-Adresse sperren.",
            title: "Eine Source Map ist in Produktion erreichbar",
        },
        en: {
            observation: "The source map `{map}` of the script `{script}` is publicly reachable and exposes the original source files.",
            recommendation: "Do not ship source maps in production or block the map address.",
            title: "A source map is reachable in production",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-scripts",
};

export default sourceMapExposed;
