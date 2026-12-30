import type { LegalInput } from "@/lib/site-check/legal/input";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { unreachable } from "@/lib/site-check/rules/legal/reach";
import { ddg5 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const imprintUnreachableRule: RuleDefinition<LegalInput> = {
    basis: [ddg5("")],
    evaluate: (input) => unreachable(input, "imprint"),
    fix: {
        change: {
            de: "Das Ziel des Impressum-Links korrigieren, sodass die Seite ohne Anmeldung mit Status 200 antwortet. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Correct the target of the imprint link so that the page answers with status 200 without a sign-in. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "server",
        requiresHumanReview: true,
        verify: {
            de: "Der Aufruf der Impressum-Adresse ohne Anmeldung liefert Status 200 und die Impressumsseite.",
            en: "Requesting the imprint address without signing in returns status 200 and the imprint page.",
        },
    },
    group: "legal-pages",
    id: "legal-imprint-unreachable",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Der Link zum Impressum führt zu `{url}` und die Seite antwortet mit Status {status}. Eine Fehlerseite oder eine Anmeldeseite ist kein frei erreichbares Impressum.",
            recommendation: [
                "Die Adresse des Impressums prüfen und dafür sorgen, dass die Seite ohne Anmeldung mit Status 200 antwortet.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Der Link zum Impressum führt nicht zu einer frei erreichbaren Seite",
        },
        en: {
            observation:
                "The imprint link leads to `{url}` and the page answers with status {status}. An error page or a sign-in page is not a freely reachable imprint.",
            recommendation: ["Check the imprint address and make sure the page answers with status 200 without a sign-in.", KEYWORD_CHECK_SENTENCE.en].join(
                " ",
            ),
            title: "The imprint link does not lead to a freely reachable page",
        },
    },
    needsLegalReview: true,
    severity: "high",
    stepKey: "legal-reach",
};

export default imprintUnreachableRule;
