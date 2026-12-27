import type { HttpScan } from "@/lib/site-check/http-types";
import { checkPages } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/** The exemplar rule: one observation, measured from the HTML, with both languages, a basis, a step and a test. */

const H1_OPEN = /<h1[\s>]/gi;

const h1Count: RuleDefinition<HttpScan> = {
    basis: [{ kind: "convention", reference: "Eine H1 je Seite", referenceEn: "One h1 per page" }],
    evaluate: (scan) =>
        checkPages(scan, (page) => {
            const count = page.body.match(H1_OPEN)?.length ?? 0;

            return count === 1 ? undefined : { count, url: page.finalUrl };
        }),
    fix: {
        change: {
            de: "Im Seiteninhalt genau ein `<h1>`-Element verwenden. Weitere `<h1>` zu `<h2>` oder tiefer machen oder, falls sie noch gebraucht werden, per CSS ausblenden.",
            en: "In the page body, use exactly one `<h1>` element. Turn further `<h1>` into `<h2>` or lower, or hide them with CSS if they are still needed.",
        },
        location: "html",
        verify: { de: "Der Quelltext der Seite enthält genau ein `<h1>`-Element.", en: "The page source contains exactly one `<h1>` element." },
    },
    group: "seo",
    id: "seo-h1-count",
    kind: "measured",
    messages: {
        de: {
            observation: "`{url}` hat {count} H1-Elemente. Jede Seite sollte genau eine haben.",
            recommendation: "Eine H1 verwenden und Wiederholungen nur per CSS ausblenden, falls sie noch gebraucht werden.",
            title: "Eine Seite hat nicht genau eine H1-Überschrift",
        },
        en: {
            observation: "`{url}` has {count} h1 elements. Every page should have exactly one.",
            recommendation: "Use one h1 and hide repeats with CSS only if they are still needed.",
            title: "A page does not have exactly one h1 heading",
        },
    },
    needsLegalReview: false,
    severity: "medium",
    stepKey: "seo-metadata",
};

export default h1Count;
