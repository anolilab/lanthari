import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasEmail } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notFound, onPage } from "@/lib/site-check/rules/legal/shared";
import { ecg5 } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

/** The Austrian counterpart of `legal-imprint-email-missing`: the same search for an e-mail address, with ECG § 5 Abs. 1 Z 3 as the basis. */
const imprintEmailMissingAtRule: RuleDefinition<LegalInput> = {
    basis: [ecg5(" Z 3")],
    evaluate: (input) => onPage(input, "imprint", (page) => (hasEmail(page.text, page.parsed) ? undefined : notFound({ url: page.url }))),
    fix: {
        change: {
            de: "Im Impressum eine E-Mail-Adresse als sichtbaren Text oder als `mailto:`-Link angeben, nicht als Bild und nicht per Skript erzeugt. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the imprint, give an e-mail address as visible text or as a `mailto:` link, not as an image and not built by a script. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Der Quelltext der Impressumsseite enthält die E-Mail-Adresse oder einen `mailto:`-Link ohne Skript.",
            en: "The source of the imprint page contains the e-mail address or a `mailto:` link without a script.",
        },
    },
    group: "legal-pages",
    id: "legal-imprint-email-missing-at",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Auf `{url}` wurde weder ein Link mit mailto noch eine Adresse in der Form name@beispiel.at gefunden. ECG § 5 Abs. 1 Z 3 nennt Angaben, auf Grund deren die Nutzer mit dem Diensteanbieter rasch und unmittelbar in Verbindung treten können, einschließlich seiner elektronischen Postadresse.",
            recommendation: [
                "Prüfen, ob eine E-Mail-Adresse im Impressum steht und nicht nur als Bild oder per Skript erzeugt wird. Ob die übrigen Kontaktangaben ausreichen, lässt sich per Textsuche nicht beurteilen.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Im Impressum wurde keine E-Mail-Adresse per Textsuche gefunden",
        },
        en: {
            observation:
                "Neither a mailto link nor an address of the form name@example.com was found on `{url}`. ECG § 5(1) item 3 names details that let users reach the service provider quickly and directly, including its electronic mail address.",
            recommendation: [
                "Check that an e-mail address is in the imprint and is not only an image or built by a script. Whether the other contact details suffice cannot be judged by text search.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "No e-mail address found in the imprint by text search",
        },
    },
    needsLegalReview: true,
    onlyIn: ["at"],
    severity: "high",
    stepKey: "legal-imprint-at",
};

export default imprintEmailMissingAtRule;
