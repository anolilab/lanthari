import type { HttpScan } from "@/lib/site-check/http-types";
import { hostOf, withUnfinishedProbes } from "@/lib/site-check/rules/technical/redirects";
import { pagesWithRole, startPage } from "@/lib/site-check/scan/scan";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/** T03, third part: the address with and the address without `www.` both answer with content, so the site exists twice. */

const wwwVariantNoRedirect: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "convention",
            reference: "One of the www and non-www addresses redirects to the other",
            referenceDe: "Von den Adressen mit und ohne www leitet eine auf die andere weiter",
        },
    ],
    evaluate: (scan) => {
        const start = startPage(scan);
        const found =
            start === undefined
                ? []
                : pagesWithRole(scan, "probe")
                      .filter(
                          (page) =>
                              page.url.startsWith("https:") &&
                              page.status === 200 &&
                              hostOf(page.finalUrl) !== hostOf(start.finalUrl) &&
                              // react-doctor-disable-next-line react-doctor/js-set-map-lookups -- a substring test on the content-type string, not a list lookup
                              (page.headers["content-type"] ?? "").includes("html"),
                      )
                      .map((page): RuleResult => {
                          return { state: "found", values: { other: start.finalUrl, url: page.finalUrl } };
                      });

        return withUnfinishedProbes(scan, found, "https:");
    },
    fix: {
        change: {
            de: "Am Webserver oder beim Hosting eine der beiden Schreibweisen (mit oder ohne www) festlegen und die andere dauerhaft mit 301 darauf weiterleiten.",
            en: "On the web server or at the host, choose one spelling (with or without www) and redirect the other to it permanently with 301.",
        },
        examples: [{ code: "HTTP/1.1 301 Moved Permanently\nLocation: https://example.com/", language: "http" }],
        location: "server",
        verify: {
            de: "Eine Anfrage an die nicht gewählte Schreibweise (etwa mit `curl -I`) liefert 301 mit einem `Location`-Header auf die gewählte.",
            en: "A request to the spelling that was not chosen (for example with `curl -I`) returns 301 with a `Location` header pointing to the chosen one.",
        },
    },
    group: "technical",
    id: "technical-www-variant-no-redirect",
    kind: "measured",
    messages: {
        de: {
            observation: "`{url}` und `{other}` liefern beide Inhalt aus, ohne dass eine Adresse auf die andere weiterleitet.",
            recommendation: "Eine der beiden Schreibweisen (mit oder ohne www) festlegen und die andere dauerhaft (301) darauf weiterleiten.",
            title: "Die Seite ist mit und ohne www erreichbar",
        },
        en: {
            observation: "`{url}` and `{other}` both serve content without one redirecting to the other.",
            recommendation: "Choose one spelling (with or without www) and redirect the other to it permanently (301).",
            title: "The site is reachable with and without www",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "technical-basics",
};

export default wwwVariantNoRedirect;
