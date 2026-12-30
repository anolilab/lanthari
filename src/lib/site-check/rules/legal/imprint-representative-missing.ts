import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasRepresentative, legalFormsIn } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notFound, notRun, onPage } from "@/lib/site-check/rules/legal/shared";
import { ddg5 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const imprintRepresentativeMissingRule: RuleDefinition<LegalInput> = {
    basis: [ddg5(" Nr. 1")],
    evaluate: (input) =>
        onPage(input, "imprint", (page) => {
            const form = legalFormsIn(page.text).find((entry) => entry.isLegalPerson);

            if (!form) {
                return notRun("not-applicable", "not-triggered", page.url);
            }

            return hasRepresentative(page.text) ? undefined : notFound({ form: form.label, url: page.url });
        }),
    fix: {
        change: {
            de: "Im Impressum die vertretungsberechtigte Person nennen, etwa Geschäftsführung oder Vorstand. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the imprint, name the authorised representative, for example the managing director or the board. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Die Impressumsseite nennt die vertretungsberechtigte Person mit Name und Funktion.",
            en: "The imprint page names the authorised representative with name and function.",
        },
    },
    group: "legal-pages",
    id: "legal-imprint-representative-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` steht die Rechtsform {form}, aber kein Wort wie Geschäftsführer, Vorstand oder vertreten durch. DDG § 5 Abs. 1 Nr. 1 nennt bei juristischen Personen den Vertretungsberechtigten.",
            recommendation: ["Prüfen, ob der Vertretungsberechtigte im Impressum steht.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "Im Impressum wurde kein Vertretungsberechtigter per Textsuche gefunden",
        },
        en: {
            observation:
                "`{url}` names the legal form {form} but no word such as managing director, board or represented by. DDG § 5(1) no. 1 names the authorised representative for legal persons.",
            recommendation: ["Check that the authorised representative is named in the imprint.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "No authorised representative found in the imprint by text search",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "legal-imprint",
};

export default imprintRepresentativeMissingRule;
