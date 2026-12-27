import type { LegalInput } from "@/lib/site-check/legal/input";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { unreachable } from "@/lib/site-check/rules/legal/reach";
import { ART_12 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyUnreachableRule: RuleDefinition<LegalInput> = {
    basis: [ART_12],
    evaluate: (input) => unreachable(input, "privacy"),
    fix: {
        change: {
            de: "Das Ziel des Links zur Datenschutzerklärung korrigieren, sodass die Seite ohne Anmeldung mit Status 200 antwortet. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Correct the target of the privacy policy link so that the page answers with status 200 without a sign-in. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "server",
        requiresHumanReview: true,
        verify: {
            de: "Der Aufruf der Adresse der Datenschutzerklärung ohne Anmeldung liefert Status 200 und die Erklärung.",
            en: "Requesting the address of the privacy policy without signing in returns status 200 and the policy.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-unreachable",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Der Link zur Datenschutzerklärung führt zu `{url}` und die Seite antwortet mit Status {status}. Eine Fehlerseite oder eine Anmeldeseite ist keine frei erreichbare Datenschutzerklärung.",
            recommendation: ["Die Adresse prüfen und dafür sorgen, dass die Seite ohne Anmeldung mit Status 200 antwortet.", KEYWORD_CHECK_SENTENCE.de].join(
                " ",
            ),
            title: "Der Link zur Datenschutzerklärung führt nicht zu einer frei erreichbaren Seite",
        },
        en: {
            observation:
                "The privacy policy link leads to `{url}` and the page answers with status {status}. An error page or a sign-in page is not a freely reachable privacy policy.",
            recommendation: ["Check the address and make sure the page answers with status 200 without a sign-in.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "The privacy policy link does not lead to a freely reachable page",
        },
    },
    needsLegalReview: true,
    severity: "high",
    stepKey: "legal-reach",
};

export default privacyUnreachableRule;
