import type { HttpScan } from "@/lib/site-check/http-types";
import { GONE, probeOf, reasonOfStatus } from "@/lib/site-check/rules/seo/probe-gap";
import { notTestedResult } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * An address that does not exist answers with a success (a soft 404): the page is shown with status 200, or the request is sent to
 * the start page. It says whether the site answers 404 or 410, not whether its error page is designed. The address is a fixed
 * one, so a finding keeps its key from check to check. A refusal (401, 403, 429) or a server error says nothing and is not tested.
 */

const notFoundStatus: RuleDefinition<HttpScan> = {
    basis: [
        { kind: "guidance", reference: "Search engine documentation on soft 404 errors", referenceDe: "Dokumentation der Suchmaschinen zu Soft-404-Fehlern" },
    ],
    evaluate: (scan) => {
        const probe = probeOf(scan, "not-found");

        if (probe.state === "none") {
            return probe.result === undefined ? [] : [probe.result];
        }

        const { page } = probe;

        if (GONE.has(page.status)) {
            return [];
        }

        return page.status >= 200 && page.status < 300
            ? [{ state: "found", values: { url: page.url } }]
            : [notTestedResult([page.url], reasonOfStatus(page.status))];
    },
    fix: {
        change: {
            de: "Den Server oder das CMS so einstellen, dass eine Adresse ohne Inhalt mit dem Status 404 antwortet und dabei eine eigene Fehlerseite mit Link zur Startseite zeigt, ohne Weiterleitung auf die Startseite.",
            en: "Set the server or the CMS so that an address with no content answers with status 404 and shows an error page of its own with a link to the start page, without redirecting to the start page.",
        },
        location: "server",
        verify: {
            de: "Der Aufruf einer Adresse, die es nicht gibt, liefert im Reiter Netzwerk der Entwicklertools den Status 404 und eine Fehlerseite.",
            en: "Requesting an address that does not exist shows status 404 and an error page in the Network tab of the developer tools.",
        },
    },
    group: "seo",
    id: "seo-not-found-status",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Adresse `{url}` gibt es nicht, antwortet aber mit einer Seite und dem Status Erfolg statt mit 404. Suchmaschinen können solche Adressen als echte Seiten aufnehmen.",
            recommendation:
                "Adressen ohne Inhalt mit dem Status 404 und einer eigenen Fehlerseite beantworten, nicht mit der Startseite oder einer Seite mit Status 200.",
            title: "Eine nicht vorhandene Adresse antwortet nicht mit 404",
        },
        en: {
            observation:
                "The address `{url}` does not exist but answers with a page and a success status instead of 404. Search engines may take such addresses for real pages.",
            recommendation: "Answer addresses with no content with status 404 and an error page of its own, not with the start page or a page with status 200.",
            title: "A missing address does not answer 404",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "seo-metadata",
};

export default notFoundStatus;
