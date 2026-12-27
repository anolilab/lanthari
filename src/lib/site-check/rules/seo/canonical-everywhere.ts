import type { HttpScan } from "@/lib/site-check/http-types";
import { linkHref, parsedBody } from "@/lib/site-check/scan/html";
import { coverage, isFullyChecked } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** The positive counterpart of SE10: every checked page names a canonical address. */

const canonicalEverywhere: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            reference: "Search engine documentation on canonical URLs",
            referenceDe: "Dokumentation der Suchmaschinen zu kanonischen Adressen",
        },
    ],
    evaluate: (scan) => {
        const { complete } = coverage(scan);

        if (!isFullyChecked(scan) || complete.some((page) => (linkHref(parsedBody(page), "canonical") ?? "").trim() === "")) {
            return [];
        }

        return [{ severity: "ok", state: "ok", values: { count: complete.length } }];
    },
    group: "seo",
    id: "seo-canonical-everywhere",
    kind: "measured",
    messages: {
        de: {
            observation: "Alle {count} geprüften Seiten nennen eine kanonische Adresse.",
            recommendation: "Nichts zu tun. Neue Seiten brauchen den Canonical-Link ebenfalls.",
            title: "Jede geprüfte Seite hat eine kanonische Adresse",
        },
        en: {
            observation: "All {count} checked pages name a canonical address.",
            recommendation: "Nothing to do. New pages need the canonical link as well.",
            title: "Every checked page has a canonical address",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "technical-basics",
};

export default canonicalEverywhere;
