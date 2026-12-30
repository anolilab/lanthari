import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasParticipationConditions, hasPrizeDraw } from "@/lib/site-check/legal/keywords";
import { findLegalPages } from "@/lib/site-check/legal/pages";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { DDG_6 } from "@/lib/site-check/rules/legal/sources";
import { checkPages } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

const prizeDrawConditionsMissingRule: RuleDefinition<LegalInput> = {
    basis: [DDG_6],
    evaluate: (input) => {
        // A privacy policy or terms that name prize draws are not the page of one.
        const legal = new Set(findLegalPages(input.http).map((entry) => entry.page?.finalUrl));

        return checkPages(input.http, (page, parsed) => {
            const hasDraw = !legal.has(page.finalUrl) && hasPrizeDraw(parsed);

            return hasDraw && !hasParticipationConditions(parsed.text, parsed) ? { url: page.finalUrl } : undefined;
        });
    },
    fix: {
        change: {
            de: "Bei dem Gewinnspiel die Teilnahmebedingungen verlinken oder direkt dort angeben. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "At the prize draw, link the conditions of participation or state them right there. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "content",
        requiresHumanReview: true,
        verify: {
            de: "Auf der Gewinnspiel-Seite steht ein Link oder Text zu den Teilnahmebedingungen.",
            en: "The prize draw page has a link or text for the conditions of participation.",
        },
    },
    group: "legal-pages",
    id: "legal-prize-draw-conditions-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` kommt ein Gewinnspiel vor, aber kein Text oder Link zu Teilnahmebedingungen. DDG § 6 Abs. 1 Nr. 4 verlangt bei Gewinnspielen mit Werbecharakter leicht zugängliche, klare Bedingungen.",
            recommendation: ["Die Teilnahmebedingungen verlinken oder an der Aktion nennen.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "Gewinnspiel ohne Hinweis auf Teilnahmebedingungen",
        },
        en: {
            observation:
                "A prize draw appears on `{url}` but no text or link for conditions of participation. DDG § 6(1) no. 4 asks for easily accessible, clear conditions for prize draws with an advertising character.",
            recommendation: ["Link the conditions of participation or state them at the promotion.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "Prize draw without a notice of the conditions of participation",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: "legal-advertising",
};

export default prizeDrawConditionsMissingRule;
