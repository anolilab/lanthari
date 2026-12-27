import type { HttpScan } from "@/lib/site-check/http-types";
import { truncateQuote } from "@/lib/site-check/message";
import { linkHref } from "@/lib/site-check/scan/html";
import { checkPages, hostWithoutWww, hostWithoutWwwOfUrl } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** SE10, second part: the canonical address of a page is on another host than the page. */

const canonicalOtherHost: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            reference: "Search engine documentation on canonical URLs",
            referenceDe: "Dokumentation der Suchmaschinen zu kanonischen Adressen",
        },
    ],
    evaluate: (scan) =>
        checkPages(scan, (page, parsed) => {
            const href = (linkHref(parsed, "canonical") ?? "").trim();

            if (href === "" || !URL.canParse(href, page.finalUrl)) {
                return undefined;
            }

            const target = new URL(href, page.finalUrl);

            return hostWithoutWww(target.hostname) === hostWithoutWwwOfUrl(page.finalUrl)
                ? undefined
                : { canonical: truncateQuote(target.href), url: page.finalUrl };
        }),
    fix: {
        change: {
            de: "Prüfen, ob die Seite bewusst auf die fremde Domain verweisen soll. Sonst den `<link rel=canonical>` im `<head>` auf die eigene Adresse der Seite setzen.",
            en: 'Check whether the page is meant to point to the other domain. Otherwise set the `<link rel="canonical">` in the `<head>` to the page\'s own address.',
        },
        examples: [{ code: '<link rel="canonical" href="https://example.com/seite">', language: "html" }],
        location: "html",
        verify: {
            de: "Der `href` des `<link rel=canonical>` im Quelltext der Seite liegt auf derselben Domain wie die Seite.",
            en: 'The `href` of the `<link rel="canonical">` in the page source is on the same domain as the page.',
        },
    },
    group: "seo",
    id: "seo-canonical-other-host",
    kind: "measured",
    messages: {
        de: {
            observation: "Die kanonische Adresse von `{url}` zeigt auf eine andere Domain, nämlich auf `{canonical}`.",
            recommendation: "Prüfen, ob die Seite wirklich auf die fremde Adresse verweisen soll. Sonst die eigene Adresse als Canonical-Link setzen.",
            title: "Die kanonische Adresse einer Seite liegt auf einer anderen Domain",
        },
        en: {
            observation: "The canonical address of `{url}` points to another domain, namely `{canonical}`.",
            recommendation: "Check whether the page should really point to the other address. Otherwise set its own address as the canonical link.",
            title: "The canonical address of a page is on another domain",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "technical-basics",
};

export default canonicalOtherHost;
