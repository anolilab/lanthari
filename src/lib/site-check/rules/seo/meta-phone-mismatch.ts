import type { HttpScan } from "@/lib/site-check/http-types";
import { truncateQuote } from "@/lib/site-check/message";
import { isSamePhone, linkedContacts, metaText, phonesIn } from "@/lib/site-check/rules/seo/contact";
import { checkPages } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** SE07, second part: a phone number in the meta tags is not the one the page shows, for example one cut off at the end. Heuristic. */

const metaPhoneMismatch: RuleDefinition<HttpScan> = {
    basis: [{ kind: "convention", reference: "Meta tags repeat what the page shows", referenceDe: "Meta-Angaben geben wieder, was die Seite zeigt" }],
    evaluate: (scan) =>
        checkPages(scan, (page, parsed) => {
            const visible = [...phonesIn(parsed.text), ...linkedContacts(parsed, "tel:")];
            const unmatched = phonesIn(metaText(parsed)).find((phone) => visible.every((shown) => !isSamePhone(phone, shown)));

            return unmatched !== undefined && visible.length > 0 ? { quote: truncateQuote(unmatched), url: page.finalUrl } : undefined;
        }),
    fix: {
        change: {
            de: "Klären, welche Telefonnummer stimmt, und sie in den Metadaten im `<head>` (Meta-Tags, strukturierte Daten) und im sichtbaren Seitentext gleich angeben.",
            en: "Establish which phone number is right and give the same one in the metadata in the `<head>` (meta tags, structured data) and in the visible page text.",
        },
        location: "content",
        verify: {
            de: "Die Telefonnummer in den Metadaten im Quelltext ist dieselbe wie die im sichtbaren Text der Seite.",
            en: "The phone number in the metadata in the page source is the same as the one in the page's visible text.",
        },
    },
    group: "seo",
    id: "seo-meta-phone-mismatch",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "In den Metadaten von `{url}` steht die Telefonnummer „{quote}“. Im sichtbaren Text derselben Seite steht eine andere. Die Prüfung ist eine Näherung und kann irren.",
            recommendation: "Prüfen, welche Nummer stimmt, und sie in Metadaten und Seitentext gleich angeben.",
            title: "Eine Telefonnummer in den Metadaten weicht vom Seitentext ab",
        },
        en: {
            observation:
                "The metadata of `{url}` names the phone number “{quote}”. The visible text of the same page shows another one. The check is an approximation and can be wrong.",
            recommendation: "Check which number is right and give the same one in the metadata and in the page text.",
            title: "A phone number in the metadata differs from the page text",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "seo-metadata",
};

export default metaPhoneMismatch;
