import type { HttpScan } from "@/lib/site-check/http-types";
import { truncateQuote } from "@/lib/site-check/message";
import { collapse, metaContent } from "@/lib/site-check/scan/html";
import { checkPages, hostWithoutWwwOfUrl } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** SE08, third part: the title is only the site name, so it says nothing about the page. */

const titleSiteNameOnly: RuleDefinition<HttpScan> = {
    basis: [{ kind: "guidance", reference: "Search engine documentation on titles", referenceDe: "Dokumentation der Suchmaschinen zu Titeln" }],
    evaluate: (scan) =>
        checkPages(scan, (page, parsed) => {
            const title = collapse(parsed.title ?? "");
            const host = hostWithoutWwwOfUrl(page.finalUrl);
            const names = [metaContent(parsed, "og:site_name") ?? "", host, host.split(".", 1)[0] ?? ""].map((name) => collapse(name).toLowerCase());

            return title !== "" && names.includes(title.toLowerCase()) ? { quote: truncateQuote(title), url: page.finalUrl } : undefined;
        }),
    fix: {
        change: {
            de: "Im `<title>`-Element den Inhalt der Seite an den Anfang stellen und den Namen der Website anhängen.",
            en: "In the `<title>` element, put what the page is about first and append the site name.",
        },
        examples: [{ code: "<title>Leistungen | Beispiel GmbH</title>", language: "html" }],
        location: "html",
        verify: {
            de: "Das `<title>` der Seite im Quelltext beginnt mit dem Seiteninhalt und enthält nicht nur den Namen der Website.",
            en: "The page's `<title>` in the source starts with what the page is about and is not only the site name.",
        },
    },
    group: "seo",
    id: "seo-title-site-name-only",
    kind: "measured",
    messages: {
        de: {
            observation: "Der Titel von `{url}` lautet nur „{quote}“ und nennt damit den Namen der Website, aber nicht den Inhalt der Seite.",
            recommendation: "Den Inhalt der Seite an den Anfang des Titels stellen und den Namen der Website anhängen.",
            title: "Der Titel einer Seite besteht nur aus dem Namen der Website",
        },
        en: {
            observation: "The title of `{url}` is only “{quote}”, which names the site but not what the page is about.",
            recommendation: "Put what the page is about at the start of the title and append the site name.",
            title: "A page title consists only of the site name",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "seo-metadata",
};

export default titleSiteNameOnly;
