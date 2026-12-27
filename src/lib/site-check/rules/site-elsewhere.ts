import type { HttpScan } from "@/lib/site-check/http-types";
import { truncateQuote } from "@/lib/site-check/message";
import { incompleteFor } from "@/lib/site-check/scan/scan";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * The address leads to another website: the start page redirects to another registrable domain, such as the sign-in page of an access
 * service, a bot challenge of another host or a moved domain. The check does not follow it, reads nothing there and judges nothing: this is the
 * one result of such a check, a "not tested" row that names the host, and no finding. It is the only rule that runs then (`run.server.ts`), in every legal area. It is in no registry, so it is not counted among the rules a site is checked against.
 */

const siteElsewhere: RuleDefinition<HttpScan> = {
    basis: [],
    evaluate: (scan) =>
        incompleteFor(scan, ["start"])
            .filter((entry) => entry.reason === "other-site")
            .slice(0, 1)
            .map((entry): RuleResult => {
                return { state: "not-tested", values: { count: 1, host: truncateQuote(entry.host ?? ""), reason: "other-site", url: entry.url } };
            }),
    group: "technical",
    id: "technical-site-elsewhere",
    kind: "measured",
    messages: {
        de: {
            observation: "Die Adresse `{url}` führt auf eine andere Website ({host}). Ihre Seiten wurden nicht gelesen und nichts wurde beurteilt.",
            recommendation: "Die Adresse der Website selbst angeben, so wie Besucher sie ohne Anmeldung erreichen.",
            title: "Die Adresse führt auf eine andere Website",
        },
        en: {
            observation: "The address `{url}` leads to another website ({host}). Its pages were not read and nothing was judged.",
            recommendation: "Give the address of the website itself, as visitors reach it without signing in.",
            title: "The address leads to another website",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "technical-basics",
};

export default siteElsewhere;
