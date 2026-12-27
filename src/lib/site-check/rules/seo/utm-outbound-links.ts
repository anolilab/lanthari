import type { HttpScan } from "@/lib/site-check/http-types";
import { truncateQuote } from "@/lib/site-check/message";
import { checkPages, hostWithoutWww, hostWithoutWwwOfUrl } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** SE11: links to other sites carry `utm_source=`, which hands the other site a campaign tag from this one. */

const utmOutboundLinks: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "convention",
            reference: "Campaign parameters belong on links into a site, not on links out of it",
            referenceDe: "Kampagnenparameter gehören an Links, die zu einer Website hinführen, nicht an Links, die von ihr wegführen",
        },
    ],
    evaluate: (scan) =>
        checkPages(scan, (page, parsed) => {
            const site = hostWithoutWwwOfUrl(page.finalUrl);
            const tagged = parsed.anchors
                .filter((anchor) => URL.canParse(anchor.href, page.finalUrl))
                .map((anchor) => new URL(anchor.href, page.finalUrl))
                .filter((link) => link.protocol.startsWith("http") && hostWithoutWww(link.hostname) !== site && link.searchParams.has("utm_source"));

            return tagged.length > 0 ? { count: tagged.length, link: truncateQuote(tagged[0]?.href ?? ""), url: page.finalUrl } : undefined;
        }),
    fix: {
        change: {
            de: "In den Links der Seite, die auf fremde Seiten zeigen, die Kampagnenparameter (`utm_source` und verwandte `utm_`-Parameter) aus dem `href` entfernen. Kampagnenparameter nur an Links verwenden, die auf die eigene Seite zeigen.",
            en: "In the links of the page that point to other sites, remove the campaign parameters (`utm_source` and related `utm_` parameters) from the `href`. Use campaign parameters only on links that point to the own site.",
        },
        location: "content",
        verify: {
            de: "Kein `<a href>` auf eine fremde Domain im Quelltext der Seite enthält `utm_source=`.",
            en: "No `<a href>` to another domain in the page source contains `utm_source=`.",
        },
    },
    group: "seo",
    id: "seo-utm-outbound-links",
    kind: "measured",
    messages: {
        de: {
            observation: "`{url}` verlinkt {count} Mal auf fremde Seiten mit `utm_source=`, zum Beispiel auf `{link}`.",
            recommendation: "Kampagnenparameter nur an Links verwenden, die auf die eigene Seite zeigen, und sie von ausgehenden Links entfernen.",
            title: "Ausgehende Links tragen einen Kampagnenparameter",
        },
        en: {
            observation: "`{url}` links to other sites with `utm_source=` {count} times, for example to `{link}`.",
            recommendation: "Use campaign parameters only on links that point to your own site and remove them from outgoing links.",
            title: "Outgoing links carry a campaign parameter",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-basics",
};

export default utmOutboundLinks;
