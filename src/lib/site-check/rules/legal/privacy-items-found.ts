import type { LegalInput } from "@/lib/site-check/legal/input";
import { privacyItemsFound } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { fine, onPage } from "@/lib/site-check/rules/legal/shared";
import { art13 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyItemsFoundRule: RuleDefinition<LegalInput> = {
    basis: [art13("1 und 2")],
    evaluate: (input) =>
        onPage(input, "privacy", (page) => {
            const items = privacyItemsFound(page.text, input.area);

            return items === "" ? undefined : fine({ items, url: page.url });
        }),
    group: "legal-pages",
    id: "legal-privacy-items-found",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` wurden Wörter zu Art. 13 DSGVO an diesen Stellen gefunden: {items}. Ob die Angaben richtig und vollständig sind, sagt die Suche nicht.",
            recommendation: ["Nichts zu tun.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "In der Datenschutzerklärung wurden Angaben nach Art. 13 DSGVO per Textsuche gefunden",
        },
        en: {
            observation:
                "Words for Art. 13 GDPR were found on `{url}` at these places: {items}. The search does not say whether the details are correct and complete.",
            recommendation: ["Nothing to do.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "Details under Art. 13 GDPR found in the privacy policy by text search",
        },
    },
    needsLegalReview: true,
    severity: "ok",
    stepKey: "legal-privacy",
};

export default privacyItemsFoundRule;
