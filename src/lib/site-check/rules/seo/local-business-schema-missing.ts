import { LOCAL_BUSINESS_TYPES } from "@/lib/site-check/data/structured-data-types";
import type { HttpScan } from "@/lib/site-check/http-types";
import { jsonLdTypes } from "@/lib/site-check/scan/html";
import type { JudgedPage } from "@/lib/site-check/scan/scan";
import { checkAcrossPages, isFixedPage } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * SE09, first part: the site shows a postal address but none of its pages carries local-business structured data.
 * Heuristic: an address is recognised by its shape (a five-digit postal code with a city, a street name with a number)
 * and an `address` element, not by understanding the text.
 */

const LOCAL_BUSINESS_SET = new Set(LOCAL_BUSINESS_TYPES);
const POSTAL_CODE = /^\d{5}$/;
const CAPITAL = /^\p{Lu}/u;
const HOUSE_NUMBER = /^\d+/;
const STREET_ENDINGS = ["allee", "gasse", "platz", "straße", "strasse", "str.", "weg"];

const words = (text: string): string[] => text.split(" ");

/** A five-digit postal code followed by a capitalised word, as in `78467 Konstanz`. */
const hasPostalCode = (text: string): boolean => {
    const list = words(text);

    return list.some((word, index) => POSTAL_CODE.test(word) && CAPITAL.test(list[index + 1] ?? ""));
};

/** A word that ends like a street name, followed by a house number, as in `Musterstraße 12`. */
const hasStreet = (text: string): boolean => {
    const list = words(text);

    return list.some((word, index) => STREET_ENDINGS.some((ending) => word.toLowerCase().endsWith(ending)) && HOUSE_NUMBER.test(list[index + 1] ?? ""));
};

const isAddressShown = ({ parsed }: JudgedPage): boolean => hasPostalCode(parsed.text) && (parsed.hasAddressElement || hasStreet(parsed.text));

const localBusinessSchemaMissing: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            reference: "Structured data documentation on local business",
            referenceDe: "Dokumentation zu strukturierten Daten für lokale Unternehmen",
        },
    ],
    evaluate: (scan) =>
        checkAcrossPages(scan, (read) => {
            // Only the pages every check reads: the verdict is about the site, so it must not change with the pages a check picked.
            const pages = read.filter(({ page }) => isFixedPage(page));
            const hasMarkup = pages.some(({ parsed }) => jsonLdTypes(parsed).some((type) => LOCAL_BUSINESS_SET.has(type)));
            const withAddress = pages.filter((judged) => isAddressShown(judged));

            return hasMarkup || withAddress.length === 0 ? [] : [{ values: { count: withAddress.length, url: withAddress[0]?.page.finalUrl ?? "" } }];
        }),
    fix: {
        change: {
            de: "Auf der Seite mit der Anschrift strukturierte Daten (JSON-LD) vom Typ `LocalBusiness` oder einem passenden Untertyp mit Name, Anschrift und Kontakt ergänzen. Die Angaben müssen mit dem sichtbaren Text der Seite übereinstimmen.",
            en: "On the page that shows the address, add structured data (JSON-LD) of the type `LocalBusiness` or a fitting subtype with name, address and contact. The details must match the page's visible text.",
        },
        location: "html",
        verify: {
            de: "Der Quelltext der Seite enthält einen JSON-LD-Block mit dem Typ `LocalBusiness` oder einem Untertyp, dessen Angaben dem sichtbaren Text entsprechen.",
            en: "The page source contains a JSON-LD block of the type `LocalBusiness` or a subtype whose details match the visible text.",
        },
    },
    group: "seo",
    id: "seo-local-business-schema-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "{count} der immer gelesenen Seiten (Startseite, Navigation, angeheftete Seiten) zeigen eine Postanschrift, zum Beispiel `{url}`, aber keine davon enthält strukturierte Daten zu einem lokalen Unternehmen.",
            recommendation:
                "Strukturierte Daten vom Typ `LocalBusiness` oder einem passenden Untertyp mit Name, Anschrift und Kontakt ergänzen. Die Erkennung der Anschrift ist eine Näherung.",
            title: "Eine Anschrift steht auf der Seite, aber keine Daten zum lokalen Unternehmen",
        },
        en: {
            observation:
                "{count} of the pages every check reads (start page, navigation, pinned pages) show a postal address, for example `{url}`, but none of them carries structured data about a local business.",
            recommendation:
                "Add structured data of the type `LocalBusiness` or a fitting subtype with name, address and contact. Recognising the address is an approximation.",
            title: "A postal address is shown, but there is no local-business data",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "seo-metadata",
};

export default localBusinessSchemaMissing;
