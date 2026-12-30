import type { HttpScan } from "@/lib/site-check/http-types";
import { truncateQuote } from "@/lib/site-check/message";
import { emailsIn, linkedContacts, metaText } from "@/lib/site-check/rules/seo/contact";
import { checkPages } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** SE07, first part: an e-mail address in the meta tags is not the one the page shows. Heuristic. */

const metaEmailMismatch: RuleDefinition<HttpScan> = {
    basis: [{ kind: "convention", reference: "Meta tags repeat what the page shows", referenceDe: "Meta-Angaben geben wieder, was die Seite zeigt" }],
    evaluate: (scan) =>
        checkPages(scan, (page, parsed) => {
            const visible = [...emailsIn(parsed.text), ...linkedContacts(parsed, "mailto:")].map((email) => email.toLowerCase());
            const shown = new Set(visible);
            const unmatched = emailsIn(metaText(parsed)).find((email) => !shown.has(email.toLowerCase()));

            return unmatched !== undefined && visible.length > 0 ? { quote: truncateQuote(unmatched), url: page.finalUrl } : undefined;
        }),
    fix: {
        change: {
            de: "Klären, welche E-Mail-Adresse stimmt, und sie in den Metadaten im `<head>` (Meta-Tags, strukturierte Daten) und im sichtbaren Seitentext gleich angeben.",
            en: "Establish which e-mail address is right and give the same one in the metadata in the `<head>` (meta tags, structured data) and in the visible page text.",
        },
        location: "content",
        verify: {
            de: "Die E-Mail-Adresse in den Metadaten im Quelltext ist dieselbe wie die im sichtbaren Text der Seite.",
            en: "The e-mail address in the metadata in the page source is the same as the one in the page's visible text.",
        },
    },
    group: "seo",
    id: "seo-meta-email-mismatch",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "In den Metadaten von `{url}` steht die E-Mail-Adresse „{quote}“. Im sichtbaren Text derselben Seite steht eine andere. Die Prüfung ist eine Näherung und kann irren.",
            recommendation: "Prüfen, welche Adresse stimmt, und sie in Metadaten und Seitentext gleich angeben.",
            title: "Eine E-Mail-Adresse in den Metadaten weicht vom Seitentext ab",
        },
        en: {
            observation:
                "The metadata of `{url}` names the e-mail address “{quote}”. The visible text of the same page shows another one. The check is an approximation and can be wrong.",
            recommendation: "Check which address is right and give the same one in the metadata and in the page text.",
            title: "An e-mail address in the metadata differs from the page text",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "seo-metadata",
};

export default metaEmailMismatch;
