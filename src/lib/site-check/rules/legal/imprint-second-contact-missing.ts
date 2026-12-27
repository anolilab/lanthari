import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasContactForm, hasPhone } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notFound, onPage } from "@/lib/site-check/rules/legal/shared";
import { ddg5 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const imprintSecondContactMissingRule: RuleDefinition<LegalInput> = {
    basis: [ddg5(" Nr. 2")],
    evaluate: (input) =>
        onPage(input, "imprint", (page) => {
            const hasSecondContact = hasPhone(page.text, page.parsed) || hasContactForm(page.page, page.text);

            return hasSecondContact ? undefined : notFound({ url: page.url });
        }),
    fix: {
        change: {
            de: "Im Impressum neben der E-Mail-Adresse einen zweiten schnellen Kontaktweg angeben, zum Beispiel eine Telefonnummer oder ein Kontaktformular. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the imprint, give a second quick means of contact besides the e-mail address, for example a phone number or a contact form. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Die Impressumsseite zeigt neben der E-Mail-Adresse eine Telefonnummer oder verlinkt ein funktionierendes Kontaktformular.",
            en: "The imprint page shows a phone number besides the e-mail address or links a working contact form.",
        },
    },
    group: "legal-pages",
    id: "legal-imprint-second-contact-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` wurde weder eine Telefonnummer noch ein Kontaktformular gefunden. DDG § 5 Abs. 1 Nr. 2 nennt Angaben für eine schnelle elektronische Kontaktaufnahme und eine unmittelbare Kommunikation.",
            recommendation: [
                "Prüfen, ob neben der E-Mail ein weiterer schneller Kontaktweg angegeben ist. Das Gesetz nennt weder die Telefonnummer noch ein Formular ausdrücklich, ob ein Formular allein genügt, ist offen.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Im Impressum wurde neben der E-Mail kein zweiter Kontaktweg per Textsuche gefunden",
        },
        en: {
            observation:
                "Neither a phone number nor a contact form was found on `{url}`. DDG § 5(1) no. 2 names details for quick electronic contact and direct communication.",
            recommendation: [
                "Check that a second quick means of contact is stated besides the e-mail. The statute names neither a phone number nor a form explicitly, whether a form alone suffices is open.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "No second means of contact found in the imprint by text search",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "legal-imprint",
};

export default imprintSecondContactMissingRule;
