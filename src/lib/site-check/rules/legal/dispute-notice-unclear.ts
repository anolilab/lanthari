import type { LegalInput } from "@/lib/site-check/legal/input";
import { onDispute } from "@/lib/site-check/rules/legal/dispute";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { ask } from "@/lib/site-check/rules/legal/shared";
import { VSBG_36 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const disputeNoticeUnclearRule: RuleDefinition<LegalInput> = {
    basis: [VSBG_36],
    evaluate: (input) =>
        onDispute(input, (best) => (best?.notice.kind === "unclear" ? ask({ quote: best.notice.quote ?? "", url: best.url }) : undefined), false),
    fix: {
        change: {
            de: "Den Text zur Verbraucherschlichtung im Impressum oder in den Bedingungen so fassen, dass er klar sagt, inwieweit der Anbieter zur Teilnahme bereit oder verpflichtet ist. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Reword the consumer arbitration text in the imprint or the terms so that it says clearly to what extent the trader is willing or obliged to take part. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Der Text enthält eine eindeutige Aussage zur Teilnahme an Schlichtungsverfahren.",
            en: "The text contains an unambiguous statement on taking part in arbitration proceedings.",
        },
    },
    group: "legal-pages",
    id: "legal-dispute-notice-unclear",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Auf `{url}` kommt ein Wort zur Verbraucherschlichtung vor, aber keine erkennbare Aussage, ob teilgenommen wird oder nicht. Gefunden wurde „{quote}“.",
            recommendation: [
                "Prüfen, ob der Text sagt, inwieweit der Unternehmer zur Teilnahme bereit oder verpflichtet ist, wie VSBG § 36 Abs. 1 Nr. 1 es nennt.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Der Hinweis zur Verbraucherschlichtung lässt sich nicht einordnen",
        },
        en: {
            observation:
                "A word about consumer arbitration appears on `{url}`, but no recognisable statement on whether the trader takes part. The text found was “{quote}”.",
            recommendation: [
                "Check that the text says to what extent the trader is willing or obliged to take part, as VSBG § 36(1) no. 1 puts it.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "The consumer arbitration notice cannot be classified",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: "legal-disputes",
};

export default disputeNoticeUnclearRule;
