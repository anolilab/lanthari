import { environmentClaims } from "@/lib/site-check/legal/claims";
import type { LegalInput } from "@/lib/site-check/legal/input";
import { truncateQuote } from "@/lib/site-check/message";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { ask, startGap } from "@/lib/site-check/rules/legal/shared";
import { uwgAnhangClaims, uwgAnhangClaimsAt } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * A page advertises with a general claim about the environment ("umweltfreundlich") or with a neutral or positive effect on the climate
 * ("klimaneutral"). Towards consumers the annexes of the German and the Austrian UWG always prohibit a general claim of this kind that rests on no
 * recognised excellent environmental performance the business can prove (4a), and a claim that a product is neutral for the climate that rests on
 * offsetting (4c). The rule finds the words and asks the owner what the claim rests on. It does not say that the claim is false or prohibited.
 * The Swiss rule on climate claims (UWG Art. 3 Abs. 1 Bst. x) asks for something else and is not built (`area-decisions.ts`).
 */
const environmentClaimQuestionRule: RuleDefinition<LegalInput> = {
    basis: [uwgAnhangClaims, uwgAnhangClaimsAt],
    evaluate: (input) => {
        const claims = environmentClaims(input.http);

        if (claims !== undefined) {
            return [{ ...ask({ quote: claims.quote, url: truncateQuote(claims.page) }), page: claims.page }];
        }

        // Nothing found: that proves nothing when the start page could not be read, since the claim may be on it.
        const gap = startGap(input.http);

        return gap === undefined ? [] : [gap];
    },
    fix: {
        change: {
            de: "Klären, worauf sich die Aussage stützt: auf eine anerkannte hervorragende Umweltleistung wie das EU-Umweltzeichen, auf eine konkrete Eigenschaft oder auf den Kauf von Ausgleichszertifikaten. Eine allgemeine Aussage direkt daneben und gut sichtbar konkret machen, etwa „Verpackung zu 100 Prozent aus Altpapier“, oder sie streichen. Aussagen zur Klimaneutralität eines Produkts, die auf Ausgleich beruhen, entfernen. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Find out what the claim rests on: a recognised excellent environmental performance such as the EU Ecolabel, a specific property, or the purchase of offsetting certificates. Make a general claim specific right next to it and clearly visible, for example 'packaging made of 100 percent recovered paper', or delete it. Remove claims that a product is climate neutral that rest on offsetting. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "content",
        requiresHumanReview: true,
        verify: {
            de: "Neben jeder allgemeinen Umweltaussage steht gut sichtbar, was genau gemeint ist, oder der Nachweis der anerkannten Umweltleistung liegt vor. Keine Aussage zur Klimaneutralität eines Produkts beruht auf Ausgleich.",
            en: "Next to every general environmental claim it says clearly and visibly what exactly is meant, or the proof of the recognised environmental performance is at hand. No claim that a product is climate neutral rests on offsetting.",
        },
    },
    group: "legal-pages",
    id: "legal-environment-claim-question",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Auf {url} steht {quote}. Der Anhang des UWG nennt in Deutschland (Nr. 4a und 4c) und in Österreich (Z 4a und 4c) zwei Arten von Aussagen in seiner Liste unlauterer Praktiken gegenüber Verbrauchern. Die erste ist eine allgemeine Umweltaussage, für die der Unternehmer keine anerkannte hervorragende Umweltleistung nachweisen kann. Die zweite ist die Aussage, ein Produkt sei hinsichtlich der Treibhausgase neutral oder positiv, wenn sie sich auf den Ausgleich von Emissionen stützt. Eine Aussage, die auf demselben Medium klar und hervorgehoben sagt, was genau gemeint ist, ist keine allgemeine Umweltaussage. Für Waren, die vor dem 27. September 2026 in Verkehr gebracht wurden, gelten Übergangsregeln. Die Prüfung findet nur die Wörter. Ob damit geworben wird, ob es um das eigene Angebot geht, worauf sich die Aussage stützt und ob sie daneben erläutert ist, kann sie nicht erkennen. Worauf stützt sich die Aussage, und lässt sie sich nachweisen?",
            recommendation: `Prüfen, worauf sich die Umweltaussage stützt, und sie konkret machen, belegen oder streichen. ${KEYWORD_CHECK_SENTENCE.de}`,
            title: "Frage zu Umweltaussagen in der Werbung",
        },
        en: {
            observation:
                "{url} says {quote}. The annex of the UWG in Germany (nos. 4a and 4c) and in Austria (items 4a and 4c) names two kinds of claim in its list of unfair practices towards consumers. The first is a general environmental claim for which the business cannot prove a recognised excellent environmental performance. The second is the claim that a product is neutral or positive in terms of greenhouse gases where it rests on offsetting emissions. A claim that says clearly and prominently on the same medium what exactly is meant is not a general environmental claim. Transitional rules apply to goods placed on the market before 27 September 2026. The check only finds the words. It cannot tell whether they are advertising, whether they are about the site's own offer, what the claim rests on, or whether it is explained next to it. What does the claim rest on, and can it be proven?",
            recommendation: `Check what the environmental claim rests on, and make it specific, prove it or delete it. ${KEYWORD_CHECK_SENTENCE.en}`,
            title: "Question about environmental claims in advertising",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: "legal-claims",
};

export default environmentClaimQuestionRule;
