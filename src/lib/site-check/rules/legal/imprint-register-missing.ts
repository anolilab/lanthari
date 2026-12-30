import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasRegisterNumber, legalFormsIn } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notFound, notRun, onPage } from "@/lib/site-check/rules/legal/shared";
import { ddg5 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const imprintRegisterMissingRule: RuleDefinition<LegalInput> = {
    basis: [ddg5(" Nr. 4")],
    evaluate: (input) =>
        onPage(input, "imprint", (page) => {
            const form = legalFormsIn(page.text).find((entry) => entry.isRegistered);

            if (!form) {
                return notRun("not-applicable", "not-triggered", page.url);
            }

            return hasRegisterNumber(page.text) ? undefined : notFound({ form: form.label, url: page.url });
        }),
    fix: {
        change: {
            de: "Im Impressum das Registergericht und die Registernummer ergänzen, falls der Anbieter eingetragen ist. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the imprint, add the register court and the register number if the provider is registered. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Die Impressumsseite nennt Registergericht und Registernummer, zum Beispiel HRB mit einer Nummer, oder es ist dokumentiert, dass keine Eintragung besteht.",
            en: "The imprint page names the register court and the register number, for example HRB with a number, or it is documented that there is no registration.",
        },
    },
    group: "legal-pages",
    id: "legal-imprint-register-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` steht die Rechtsform {form}, aber keine Registernummer wie HRB oder HRA mit Nummer. DDG § 5 Abs. 1 Nr. 4 nennt das Register und die Nummer, wenn der Anbieter eingetragen ist.",
            recommendation: [
                "Prüfen, ob Registergericht und Registernummer im Impressum stehen. Besteht keine Eintragung, entfällt die Angabe.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Im Impressum wurde keine Registernummer per Textsuche gefunden",
        },
        en: {
            observation:
                "`{url}` names the legal form {form} but no register number such as HRB or HRA with a number. DDG § 5(1) no. 4 names the register and the number if the provider is registered.",
            recommendation: [
                "Check that the register court and the register number are in the imprint. Without a registration the detail does not apply.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "No register number found in the imprint by text search",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "legal-imprint",
};

export default imprintRegisterMissingRule;
