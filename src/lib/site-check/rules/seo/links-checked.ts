import type { HttpScan } from "@/lib/site-check/http-types";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * What the link check looked at, as an information line: how many addresses it asked, how many it could not judge (401, 403 and
 * 429, other answers that say nothing about the link, and a timeout on another site), how many robots.txt excludes and how many it
 * did not finish or leave out. Only a service run has it. It says nothing about broken links, which `seo-broken-links` reports.
 */

const linksChecked: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "convention",
            reference: "The addresses the pages link to were asked for their status",
            referenceDe: "Die Adressen, auf die die Seiten verlinken, wurden nach ihrem Status gefragt",
        },
    ],
    evaluate: ({ linkCheck }) =>
        linkCheck === undefined || linkCheck.checked + linkCheck.excluded === 0
            ? []
            : [
                  {
                      severity: "ok",
                      state: "ok",
                      values: {
                          checked: linkCheck.checked,
                          excluded: linkCheck.excluded,
                          left: linkCheck.notAsked,
                          open: linkCheck.unanswered,
                          unclear: linkCheck.unclear,
                      },
                  },
              ],
    group: "seo",
    id: "seo-links-checked",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Prüfung hat {checked} Adressen aus den Links der Website abgefragt, aus den gelesenen Seiten und aus den früheren Prüfungen. {unclear} davon sagen nichts über den Link (Status 401, 403, 429 oder eine andere Antwort, bei fremden Websites auch keine Antwort in 5 Sekunden); {open} blieben unbeantwortet (die Zeit lief ab, oder die 4 Anfragen an ihre Website waren verbraucht), {excluded} sind von robots.txt ausgeschlossen und wurden nicht abgefragt, {left} wurden wegen der Obergrenze nicht abgefragt.",
            recommendation: "Nichts zu tun.",
            title: "Die Links der Seiten wurden geprüft",
        },
        en: {
            observation:
                "The check asked for {checked} addresses from the links of the site, from the pages it read and from earlier checks. {unclear} of them say nothing about the link (status 401, 403, 429 or another answer, and for other sites no answer in 5 seconds); {open} stayed unanswered (the time ran out, or the 4 requests to their site were used up), {excluded} are excluded by robots.txt and were not asked, and {left} were not asked because of the limit.",
            recommendation: "Nothing to do.",
            title: "The links of the pages were checked",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "seo-links",
};

export default linksChecked;
