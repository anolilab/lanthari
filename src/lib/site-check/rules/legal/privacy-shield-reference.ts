import type { LegalInput } from "@/lib/site-check/legal/input";
import { privacyShieldQuote } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { found, onPage } from "@/lib/site-check/rules/legal/shared";
import { DPF_DECISION, DSGVO_45, PRIVACY_SHIELD_ANNULLED, PRIVACY_SHIELD_DECISION } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyShieldReferenceRule: RuleDefinition<LegalInput> = {
    basis: [DSGVO_45, PRIVACY_SHIELD_DECISION, PRIVACY_SHIELD_ANNULLED, DPF_DECISION],
    evaluate: (input) =>
        onPage(input, "privacy", (page) => {
            const quote = privacyShieldQuote(page.text);

            return quote === undefined ? undefined : found({ quote, url: page.url });
        }),
    fix: {
        change: {
            de: "In der Datenschutzerklärung den Verweis auf das EU-US Privacy Shield durch das EU-US Data Privacy Framework oder eine andere Garantie nach Art. 46 DSGVO ersetzen. Ein Hinweis darauf, dass der alte Beschluss seit Juli 2020 nicht mehr gilt, bleibt stehen.",
            en: "In the privacy policy, replace the reference to the EU-US Privacy Shield with the EU-US Data Privacy Framework or another safeguard under Art. 46 GDPR. A note that the old decision has not applied since July 2020 may stay.",
        },
        location: "legal",
        verify: {
            de: "Die Datenschutzerklärung nennt das EU-US Privacy Shield nicht mehr als Grundlage einer Übermittlung, oder nur noch als erledigte frühere Grundlage.",
            en: "The privacy policy no longer names the EU-US Privacy Shield as a basis for a transfer, or only as a former basis that no longer applies.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-privacy-shield-reference",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Auf `{url}` steht das EU-US Privacy Shield als Grundlage für eine Übermittlung in die USA, zum Beispiel in „{quote}“. Der Gerichtshof der Europäischen Union hat den Angemessenheitsbeschluss 2016/1250 am 16. Juli 2020 für ungültig erklärt. Nachfolger ist der Angemessenheitsbeschluss 2023/1795 zum EU-US Data Privacy Framework.",
            recommendation: [
                "Die Angabe zur Übermittlung in die USA auf das EU-US Data Privacy Framework umstellen, sofern die Voraussetzungen dafür bestehen, oder eine andere Garantie nach Art. 46 DSGVO nennen.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Die Datenschutzerklärung nennt noch das EU-US Privacy Shield",
        },
        en: {
            observation:
                "`{url}` names the EU-US Privacy Shield as a basis for transferring data to the US, for example in “{quote}”. The Court of Justice of the European Union invalidated adequacy decision 2016/1250 on 16 July 2020. Its successor is adequacy decision 2023/1795 on the EU-US Data Privacy Framework.",
            recommendation: [
                "Update the statement on transfers to the US to the EU-US Data Privacy Framework where its conditions are met, or name another safeguard under Art. 46 GDPR.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "The privacy policy still names the EU-US Privacy Shield",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "legal-privacy",
};

export default privacyShieldReferenceRule;
