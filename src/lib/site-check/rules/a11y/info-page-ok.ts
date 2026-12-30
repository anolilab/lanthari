import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { isComplete } from "@/lib/site-check/rules/a11y/information";
import { INFORMATION_BASIS } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * A01, positive observation: every condition the other parts test is met. It says what was found, not that the
 * information is complete or correct: that is a question for the owner.
 */

const a11yInfoPageOk: RuleDefinition<AccessibilityScan> = {
    basis: [INFORMATION_BASIS],
    evaluate: (scan) => (isComplete(scan) ? [{ state: "ok", values: { url: scan.information.url ?? "" } }] : []),
    group: "accessibility",
    id: "a11y-info-page-ok",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` kommt per Textsuche das Wort Marktüberwachung vor, die Seite ist von allen gelesenen ausgewählten Seiten aus verlinkt und die automatische Prüfung meldet dort keine Fehler. Ob tatsächlich eine Behörde genannt ist und ob die Angaben vollständig und richtig sind, ist damit nicht geprüft.",
            recommendation: "Nichts zu tun.",
            title: "Die Informationen zur Barrierefreiheit sind auffindbar",
        },
        en: {
            observation:
                "By text search, the words market surveillance appear on `{url}`, the page is linked from every selected page that was read, and the automated check reports no errors there. Whether an authority is actually named and whether the details are complete and correct has not been checked.",
            recommendation: "Nothing to do.",
            title: "The accessibility information can be found",
        },
    },
    needsLegalReview: true,
    severity: "ok",
    stepKey: "a11y-information-page",
};

export default a11yInfoPageOk;
