import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasEmail, hasPostalAddress, hasRegisterNumber, hasTaxId } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { fine, onPage } from "@/lib/site-check/rules/legal/shared";
import { ddg5 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const imprintItemsFoundRule: RuleDefinition<LegalInput> = {
    basis: [ddg5("")],
    evaluate: (input) =>
        onPage(input, "imprint", (page) => {
            const items = [
                hasPostalAddress(page.text, page.parsed) ? "Nr. 1" : "",
                hasEmail(page.text, page.parsed) ? "Nr. 2" : "",
                hasRegisterNumber(page.text) ? "Nr. 4" : "",
                hasTaxId(page.text) ? "Nr. 6" : "",
            ].filter(Boolean);

            return items.length === 0 ? undefined : fine({ items: items.join(", "), url: page.url });
        }),
    group: "legal-pages",
    id: "legal-imprint-items-found",
    kind: "heuristic",
    messages: {
        de: {
            observation: "Auf `{url}` wurden Angaben zu DDG § 5 Abs. 1 {items} gefunden. Ob sie richtig und vollständig sind, sagt die Suche nicht.",
            recommendation: ["Nichts zu tun.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "Im Impressum wurden Angaben nach DDG § 5 per Textsuche gefunden",
        },
        en: {
            observation: "Details for DDG § 5(1) {items} were found on `{url}`. The search does not say whether they are correct and complete.",
            recommendation: ["Nothing to do.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "Details under DDG § 5 found in the imprint by text search",
        },
    },
    needsLegalReview: true,
    severity: "ok",
    stepKey: "legal-imprint",
};

export default imprintItemsFoundRule;
