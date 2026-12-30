import type { LegalInput } from "@/lib/site-check/legal/input";
import { onDispute } from "@/lib/site-check/rules/legal/dispute";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notFound } from "@/lib/site-check/rules/legal/shared";
import { VSBG_36 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const disputeBodyMissingRule: RuleDefinition<LegalInput> = {
    basis: [VSBG_36],
    evaluate: (input) =>
        onDispute(
            input,
            (best) =>
                best?.notice.kind === "willing" && !best.notice.hasBodyDetails ? notFound({ quote: best.notice.quote ?? "", url: best.url }) : undefined,
            false,
        ),
    fix: {
        change: {
            de: "Im Hinweis zur Verbraucherschlichtung im Impressum oder in den Bedingungen die zuständige Schlichtungsstelle mit Anschrift und Webadresse nennen. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the consumer arbitration notice in the imprint or the terms, name the competent arbitration body with its address and web address. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Der Hinweis nennt die Schlichtungsstelle mit Postleitzahl, Ort und einer Webadresse.",
            en: "The notice names the arbitration body with a postcode, a city and a web address.",
        },
    },
    group: "legal-pages",
    id: "legal-dispute-body-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Der Hinweis auf `{url}` sagt, dass teilgenommen wird, nennt aber in seiner Nähe keine Webadresse und keine Postleitzahl. Gefunden wurde „{quote}“. VSBG § 36 Abs. 1 Nr. 2 verlangt bei Teilnahme Anschrift und Webseite der Stelle und eine Erklärung zur Teilnahme.",
            recommendation: ["Prüfen, ob die zuständige Verbraucherschlichtungsstelle mit Anschrift und Webseite genannt ist.", KEYWORD_CHECK_SENTENCE.de].join(
                " ",
            ),
            title: "Beim Hinweis zur Verbraucherschlichtung wurde keine Schlichtungsstelle mit Anschrift und Webseite gefunden",
        },
        en: {
            observation:
                "The notice on `{url}` says the trader takes part but names no web address and no postcode near it. The text found was “{quote}”. VSBG § 36(1) no. 2 asks for the body's address and website and a declaration of participation when the trader takes part.",
            recommendation: ["Check that the competent consumer arbitration body is named with its address and website.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "No arbitration body with address and website found in the consumer arbitration notice",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "legal-disputes",
};

export default disputeBodyMissingRule;
