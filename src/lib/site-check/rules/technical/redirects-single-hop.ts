import type { HttpScan } from "@/lib/site-check/http-types";
import { hopsOf, redirectPages, timedOutProbes } from "@/lib/site-check/rules/technical/redirects";
import type { RuleDefinition } from "@/lib/site-check/types";

/** A positive observation: the HTTP address redirects to HTTPS in one step and no probed address takes more than one. */

const redirectsSingleHop: RuleDefinition<HttpScan> = {
    basis: [
        { kind: "convention", reference: "Redirects customarily take one step", referenceDe: "Eine Weiterleitung braucht üblicherweise nur einen Schritt" },
    ],
    evaluate: (scan) => {
        const pages = redirectPages(scan);
        const hasHttpRedirect = pages.some((page) => page.url.startsWith("http:") && page.finalUrl.startsWith("https:") && hopsOf(page) === 1);

        if (!hasHttpRedirect || timedOutProbes(scan).length > 0 || pages.some((page) => hopsOf(page) > 1)) {
            return [];
        }

        return [{ severity: "ok", state: "ok", values: { count: pages.filter((page) => hopsOf(page) === 1).length } }];
    },
    group: "technical",
    id: "technical-redirects-single-hop",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Adresse ohne HTTPS führt in einem Schritt zur HTTPS-Seite. Insgesamt brauchen {count} der geprüften Adressen genau eine Weiterleitung.",
            recommendation: "Nichts zu tun.",
            title: "Weiterleitungen brauchen nur einen Schritt",
        },
        en: {
            observation: "The address without HTTPS leads to the HTTPS page in one step. In total {count} of the checked addresses need exactly one redirect.",
            recommendation: "Nothing to do.",
            title: "Redirects take one step only",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "technical-basics",
};

export default redirectsSingleHop;
