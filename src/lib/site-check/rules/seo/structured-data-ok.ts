import type { HttpScan } from "@/lib/site-check/http-types";
import { gapsOf, knownTypesOf } from "@/lib/site-check/rules/seo/structured-data-gaps";
import { parsedBody } from "@/lib/site-check/scan/html";
import { coverage, isFixedPage, isFullyChecked, startPage } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The positive counterpart of the two structured-data rules: the pages every check reads carry structured data of a type Google
 * documents, none of it is faulty and none lacks a required property. Judged on those pages only, so the answer does not change
 * with the sample pages a check picked; a faulty sample page is reported on its own.
 */

const GUIDANCE_URL = "https://developers.google.com/search/docs/appearance/structured-data/search-gallery";

const structuredDataOk: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            readOn: "2026-12-06",
            reference: "Search Central, structured data by feature",
            referenceDe: "Google Search Central, strukturierte Daten nach Funktion",
            url: GUIDANCE_URL,
        },
    ],
    evaluate: (scan) => {
        if (!isFullyChecked(scan)) {
            return [];
        }

        const start = startPage(scan);
        const pages = coverage(scan).complete.filter((page) => isFixedPage(page));
        const data = pages.map((page) => {
            return { data: parsedBody(page).structuredData, isStart: page === start };
        });
        const types = [...new Set(data.flatMap((entry) => knownTypesOf(entry.data)))];

        types.sort((a, b) => a.localeCompare(b, "en"));

        const isFaulty = data.some((entry) => gapsOf(entry.data, entry.isStart).length > 0 || entry.data.invalidBlocks + entry.data.untyped > 0);

        return isFaulty || types.length === 0 ? [] : [{ severity: "ok", state: "ok", values: { types: types.join(", ") } }];
    },
    group: "seo",
    id: "seo-structured-data-ok",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Seiten tragen strukturierte Daten der Typen {types}. Die Daten lassen sich lesen, und es fehlt keine Pflichtangabe, die Google für diese Typen nennt.",
            recommendation: "Nichts zu tun. Die Daten müssen weiterhin mit dem sichtbaren Inhalt übereinstimmen, auch nach Umbauten.",
            title: "Die strukturierten Daten sind lesbar und vollständig",
        },
        en: {
            observation:
                "The pages carry structured data of the types {types}. The data can be read, and no required property that Google names for these types is missing.",
            recommendation: "Nothing to do. The data must keep matching the visible content, also after changes to the site.",
            title: "The structured data is readable and complete",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "seo-structured-data",
};

export default structuredDataOk;
