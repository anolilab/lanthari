import type { HttpScan } from "@/lib/site-check/http-types";
import { truncateQuote } from "@/lib/site-check/message";
import { withStartPage } from "@/lib/site-check/rules/technical/start";
import { parsedBody } from "@/lib/site-check/scan/html";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Links that open a new tab without `noopener` or `noreferrer` in `rel`. Current browsers isolate the new tab from the
 * opener by default for `target="_blank"`; the attribute still covers older browsers and embedded web views. A low
 * maintenance hint, not a claim that a page is unsafe today.
 */

const MAX_NAMED = 3;

const hasProtection = (rel: string): boolean =>
    rel
        .toLowerCase()
        .split(/\s+/u)
        .some((token) => token === "noopener" || token === "noreferrer");

const blankNoopener: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            readOn: "2026-12-29",
            reference: "MDN, rel=noopener",
            referenceDe: "MDN, rel=noopener",
            url: "https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/rel/noopener",
        },
    ],
    evaluate: (scan) =>
        withStartPage(
            scan,
            (start) => {
                const unprotected = parsedBody(start).blankLinks.filter((link) => !hasProtection(link.rel));

                if (unprotected.length === 0) {
                    return [];
                }

                const named = unprotected.slice(0, MAX_NAMED).map((link) => truncateQuote(link.href, 120));

                return [
                    {
                        page: start.finalUrl,
                        state: "found",
                        values: {
                            count: unprotected.length,
                            items: `${named.join(", ")}${unprotected.length > MAX_NAMED ? " …" : ""}`,
                            url: start.finalUrl,
                        },
                    },
                ];
            },
            { needsHtml: true },
        ),
    fix: {
        change: {
            de: "Bei Links mit `target=_blank` das Attribut `rel` mit `noopener noreferrer` setzen. Aktuelle Browser trennen den neuen Tab ohnehin, ältere Browser und eingebettete Ansichten nicht.",
            en: "On links with `target=_blank`, set the `rel` attribute to `noopener noreferrer`. Current browsers separate the new tab anyway, older browsers and embedded web views do not.",
        },
        examples: [{ code: '<a href="https://example.com" target="_blank" rel="noopener noreferrer">More</a>', language: "html" }],
        location: "html",
        verify: {
            de: "Jeder Link mit `target=_blank` trägt `noopener` oder `noreferrer` im `rel`-Attribut.",
            en: "Every link with `target=_blank` carries `noopener` or `noreferrer` in the `rel` attribute.",
        },
    },
    group: "technical",
    id: "technical-blank-noopener",
    kind: "measured",
    messages: {
        de: {
            observation: "`{url}` öffnet {count} Links in einem neuen Tab, ohne `noopener` oder `noreferrer` im `rel`-Attribut zu setzen: {items}.",
            recommendation:
                "Bei diesen Links das Attribut `rel` mit `noopener noreferrer` setzen, damit der neue Tab keinen Zugriff auf die ursprüngliche Seite hat.",
            title: "Links in einem neuen Tab sind nicht mit noopener abgesichert",
        },
        en: {
            observation: "`{url}` opens {count} links in a new tab without setting `noopener` or `noreferrer` in the `rel` attribute: {items}.",
            recommendation: "Set the `rel` attribute to `noopener noreferrer` on these links so the new tab has no access to the original page.",
            title: "Links in a new tab are not protected with noopener",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-hardening",
};

export default blankNoopener;
