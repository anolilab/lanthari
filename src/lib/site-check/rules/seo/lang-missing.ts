import type { HttpScan } from "@/lib/site-check/http-types";
import { checkPages } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** SE10, third part: the `html` element has no `lang` attribute. */

const langMissing: RuleDefinition<HttpScan> = {
    basis: [
        { kind: "guidance", reference: "Search engine documentation on page language", referenceDe: "Dokumentation der Suchmaschinen zur Sprache einer Seite" },
    ],
    evaluate: (scan) => checkPages(scan, (page, parsed) => ((parsed.lang ?? "") === "" ? { url: page.finalUrl } : undefined)),
    fix: {
        change: {
            de: "Am `<html>`-Element jeder Seite das Attribut `lang` mit dem Sprachcode der Seite setzen.",
            en: "Set the `lang` attribute with the page's language code on the `<html>` element of every page.",
        },
        examples: [{ code: '<html lang="de">', language: "html" }],
        location: "html",
        verify: {
            de: "Der Quelltext der Seite beginnt mit einem `<html>`-Element, das ein `lang`-Attribut trägt.",
            en: "The page source starts with an `<html>` element that carries a `lang` attribute.",
        },
    },
    group: "seo",
    id: "seo-lang-missing",
    kind: "measured",
    messages: {
        de: {
            observation: "Das `html`-Element von `{url}` hat kein `lang`-Attribut.",
            recommendation: "Die Sprache der Seite am `html`-Element angeben, zum Beispiel `lang=de`.",
            title: "Eine Seite gibt ihre Sprache nicht an",
        },
        en: {
            observation: "The `html` element of `{url}` has no `lang` attribute.",
            recommendation: "State the page language on the `html` element, for example `lang=en`.",
            title: "A page does not state its language",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-basics",
};

export default langMissing;
