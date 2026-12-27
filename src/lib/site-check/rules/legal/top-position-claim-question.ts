import { topPositionClaims } from "@/lib/site-check/legal/claims";
import type { LegalInput } from "@/lib/site-check/legal/input";
import { truncateQuote } from "@/lib/site-check/message";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { ask, startGap } from "@/lib/site-check/rules/legal/shared";
import { uwg5, uwg2At1 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * A page says that the business is the first in its market ("die Nr. 1", "Marktführer"). The German (§ 5) and the Austrian UWG (§ 2) treat untrue
 * and deceptive statements about a business as misleading; no provision is about this kind of claim in particular, and a true one is allowed. The
 * rule finds the words and asks the owner whether the claim can be proven. The Swiss UWG Art. 3 Abs. 1 Bst. b is likewise general and
 * is not built (`area-decisions.ts`).
 */
const topPositionClaimQuestionRule: RuleDefinition<LegalInput> = {
    basis: [uwg5, uwg2At1],
    evaluate: (input) => {
        const claims = topPositionClaims(input.http);

        if (claims !== undefined) {
            return [{ ...ask({ quote: claims.quote, url: truncateQuote(claims.page) }), page: claims.page }];
        }

        // Nothing found: that proves nothing when the start page could not be read, since the claim may be on it.
        const gap = startGap(input.http);

        return gap === undefined ? [] : [gap];
    },
    fix: {
        change: {
            de: "Klären, für welchen Markt und welchen Zeitraum die Aussage gilt und mit welchen Zahlen sie sich belegen lässt, etwa Umsatz oder Marktanteil aus einer nachprüfbaren Quelle. Markt, Zeitraum und Quelle bei der Aussage nennen. Ohne Beleg die Aussage streichen oder abschwächen. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Find out for which market and which period the claim holds and which figures prove it, for example turnover or market share from a source that can be checked. Name the market, the period and the source at the claim. Without proof, delete the claim or tone it down. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "content",
        requiresHumanReview: true,
        verify: {
            de: "Bei der Aussage stehen Markt, Zeitraum und Quelle, und der Beleg liegt vor, oder die Aussage steht nicht mehr auf der Seite.",
            en: "The market, the period and the source are named at the claim and the proof is at hand, or the claim is no longer on the page.",
        },
    },
    group: "legal-pages",
    id: "legal-top-position-claim-question",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Auf {url} steht {quote}. Irreführend ist Werbung nach § 5 UWG in Deutschland und nach § 2 UWG in Österreich, wenn sie unwahre oder zur Täuschung geeignete Angaben über das Unternehmen enthält. Eine wahre Aussage über die Spitzenstellung ist erlaubt. Die Prüfung findet nur die Wörter. Ob sie das eigene Unternehmen meinen, für welchen Markt sie gelten und ob sie stimmen, kann sie nicht erkennen. Ist die Spitzenstellung mit aktuellen Zahlen belegbar?",
            recommendation: `Prüfen, ob sich die Spitzenstellung belegen lässt, und Markt, Zeitraum und Quelle nennen oder die Aussage streichen. ${KEYWORD_CHECK_SENTENCE.de}`,
            title: "Frage zur Werbung mit einer Spitzenstellung",
        },
        en: {
            observation:
                "{url} says {quote}. Advertising is misleading under § 5 UWG in Germany and § 2 UWG in Austria if it contains untrue or deceptive statements about the business. A true claim to the first place is allowed. The check only finds the words. It cannot tell whether they mean the site's own business, for which market they hold, or whether they are true. Can the first place be proven with current figures?",
            recommendation: `Check whether the first place can be proven, and name the market, the period and the source or delete the claim. ${KEYWORD_CHECK_SENTENCE.en}`,
            title: "Question about advertising with a first place",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: "legal-claims",
};

export default topPositionClaimQuestionRule;
