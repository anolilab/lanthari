import type { HttpScan } from "@/lib/site-check/http-types";
import { linkHref } from "@/lib/site-check/scan/html";
import { checkPages } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** SE10, first part: a page names no canonical address. */

const canonicalMissing: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            reference: "Search engine documentation on canonical URLs",
            referenceDe: "Dokumentation der Suchmaschinen zu kanonischen Adressen",
        },
    ],
    evaluate: (scan) => checkPages(scan, (page, parsed) => ((linkHref(parsed, "canonical") ?? "").trim() === "" ? { url: page.finalUrl } : undefined)),
    fix: {
        change: {
            de: "Im `<head>` jeder Seite einen `<link rel=canonical>` mit der bevorzugten, vollständigen Adresse der Seite ergänzen.",
            en: 'In the `<head>` of every page, add a `<link rel="canonical">` with the page\'s preferred, absolute address.',
        },
        examples: [{ code: '<link rel="canonical" href="https://example.com/seite">', language: "html" }],
        location: "html",
        verify: {
            de: "Der Quelltext der Seite enthält genau einen `<link rel=canonical>`, dessen `href` die eigene Adresse der Seite ist.",
            en: 'The page source contains exactly one `<link rel="canonical">` whose `href` is the page\'s own address.',
        },
    },
    group: "seo",
    id: "seo-canonical-missing",
    kind: "measured",
    messages: {
        de: {
            observation: "`{url}` nennt keine kanonische Adresse (`rel=canonical`).",
            recommendation: "Auf jeder Seite die bevorzugte Adresse als Canonical-Link angeben, damit Varianten derselben Seite nicht einzeln gelistet werden.",
            title: "Eine Seite hat keine kanonische Adresse",
        },
        en: {
            observation: "`{url}` names no canonical address (`rel=canonical`).",
            recommendation: "Give the preferred address as a canonical link on every page so that variants of the same page are not listed separately.",
            title: "A page has no canonical address",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-basics",
};

export default canonicalMissing;
