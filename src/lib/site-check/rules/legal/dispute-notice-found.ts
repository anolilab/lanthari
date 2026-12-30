import type { LegalInput } from "@/lib/site-check/legal/input";
import { onDispute } from "@/lib/site-check/rules/legal/dispute";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { fine } from "@/lib/site-check/rules/legal/shared";
import { VSBG_36 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const disputeNoticeFoundRule: RuleDefinition<LegalInput> = {
    basis: [VSBG_36],
    evaluate: (input) =>
        onDispute(
            input,
            (best) => {
                const isWilling = best?.notice.kind === "willing" && best.notice.hasBodyDetails;

                return best && (isWilling || best.notice.kind === "not-willing") ? fine({ quote: best.notice.quote ?? "", url: best.url }) : undefined;
            },
            false,
        ),
    group: "legal-pages",
    id: "legal-dispute-notice-found",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` steht ein Hinweis zur Verbraucherschlichtung, zum Beispiel „{quote}“. Ob er den Anforderungen von VSBG § 36 genügt, sagt die Suche nicht.",
            recommendation: ["Nichts zu tun.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "Ein Hinweis zur Verbraucherschlichtung wurde gefunden",
        },
        en: {
            observation: "A notice on consumer arbitration is on `{url}`, for example “{quote}”. The search does not say whether it meets VSBG § 36.",
            recommendation: ["Nothing to do.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "A consumer arbitration notice was found",
        },
    },
    needsLegalReview: true,
    severity: "ok",
    stepKey: "legal-disputes",
};

export default disputeNoticeFoundRule;
