import type { LegalInput } from "@/lib/site-check/legal/input";
import { hasDoubleOptInNote } from "@/lib/site-check/legal/keywords";
import { formsOf } from "@/lib/site-check/rules/legal/forms";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { ask, readPageOfKind } from "@/lib/site-check/rules/legal/shared";
import { ART_7_ABS_1, DOUBLE_OPT_IN_CONVENTION } from "@/lib/site-check/rules/legal/sources";
import { listedPages, sortedPages } from "@/lib/site-check/rules/page-list";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * A newsletter form is on the site: an e-mail field and the words for a newsletter, no free-text field and no password. Whether the
 * sign-up is only valid after a confirmation in an e-mail (double opt-in) cannot be seen from outside. Art. 7 para. 1 of the GDPR has
 * the controller prove that the person consented where the processing rests on consent, and the Regulation does not name the
 * procedure. The rule asks the owner and never says whether the procedure is used or required. One question for the site, whichever
 * pages carry the form, and whether the form has a note about the privacy policy is the other rule's business.
 *
 * A sign-up that a newsletter service builds with its script or shows in a frame is not in the page source: it is reported as not tested, and
 * the question is not asked about it.
 */

const evaluate = (input: LegalInput): RuleResult[] => {
    const { forms, unseenNewsletter } = formsOf(input);
    const urls = sortedPages(forms.filter((form) => form.kind === "newsletter").map((form) => form.page));

    if (urls.length > 0) {
        // The privacy policy describes the confirmation: the question is answered.
        const privacy = readPageOfKind(input, "privacy");

        return "text" in privacy && hasDoubleOptInNote(privacy.text) ? [] : [ask({ count: urls.length, url: input.http.origin, ...listedPages(urls) })];
    }

    // A sign-up that a newsletter service builds or frames is not in the source: nothing is asked, and it is said so.
    const unseen = sortedPages(unseenNewsletter);

    return unseen.length === 0 ? [] : [{ state: "not-tested", values: { count: unseen.length, reason: "form-not-in-source", url: unseen[0] ?? "" } }];
};

const newsletterDoubleOptInQuestionRule: RuleDefinition<LegalInput> = {
    basis: [ART_7_ABS_1, DOUBLE_OPT_IN_CONVENTION],
    evaluate,
    fix: {
        change: {
            de: "Klären, wie die Anmeldung zum Newsletter bestätigt wird. Üblich ist eine E-Mail an die angegebene Adresse mit einem Link, der die Anmeldung erst gültig macht (Double-Opt-in), und eine Aufzeichnung, wann und wie bestätigt wurde. Bei den Einstellungen des Newsletter-Dienstes nachsehen, ob dieses Verfahren eingeschaltet ist. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Find out how the newsletter sign-up is confirmed. It is customary to send an e-mail to the given address with a link that makes the sign-up valid only once it is followed (double opt-in), and to keep a record of when and how it was confirmed. Check the settings of the newsletter service to see whether this procedure is switched on. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "process",
        requiresHumanReview: true,
        verify: {
            de: "Eine Testanmeldung führt zu einer E-Mail mit einem Bestätigungslink, und erst nach dem Klick auf den Link kommen Newsletter an.",
            en: "A test sign-up leads to an e-mail with a confirmation link, and newsletters arrive only after the link is clicked.",
        },
    },
    group: "legal-pages",
    id: "legal-newsletter-double-opt-in-question",
    kind: "owner-question",
    messages: {
        de: {
            observation:
                "Auf der Website `{url}` steht auf {count} {count:Seite|Seiten} ({listedDe}) ein Formular zur Anmeldung für einen Newsletter. Ob die Anmeldung erst nach einer Bestätigung in einer E-Mail gültig wird (Double-Opt-in), lässt sich von außen nicht erkennen. Die DSGVO nennt dieses Verfahren nicht, nach Art. 7 Abs. 1 muss der Verantwortliche aber nachweisen können, dass die betroffene Person eingewilligt hat, wenn die Verarbeitung auf einer Einwilligung beruht. Wird die Anmeldung per E-Mail bestätigt und wird diese Bestätigung festgehalten?",
            recommendation: [
                "Klären, wie die Anmeldung bestätigt wird, und ob festgehalten wird, wann und wie das geschah. Die Prüfung erkennt nur Formulare im Quelltext der Seite.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Frage zur Bestätigung der Newsletter-Anmeldung",
        },
        en: {
            observation:
                "On the site `{url}` there is a newsletter sign-up form on {count} {count:page|pages} ({listedEn}). Whether the sign-up becomes valid only after a confirmation in an e-mail (double opt-in) cannot be seen from outside. The GDPR does not name this procedure, but under Art. 7(1) the controller must be able to demonstrate that the person consented where the processing rests on consent. Is the sign-up confirmed by e-mail, and is that confirmation recorded?",
            recommendation: [
                "Find out how the sign-up is confirmed and whether it is recorded when and how that happened. The check reads only forms in the page source.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "Question about the confirmation of the newsletter sign-up",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: "legal-forms",
};

export default newsletterDoubleOptInQuestionRule;
