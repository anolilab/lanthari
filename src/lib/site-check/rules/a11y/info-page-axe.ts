import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { informationPage } from "@/lib/site-check/rules/a11y/information";
import { INFORMATION_BASIS } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * A01, part 4: the page with the accessibility information has to be available "in barrierefreier Form" (BFSG § 14
 * Abs. 1 Nr. 2), so it is held to the same automated check as the other pages. The baseline pass decides; if the page
 * was not scanned, the result is not tested with the page's reason.
 */

const a11yInfoPageAxe: RuleDefinition<AccessibilityScan> = {
    basis: [INFORMATION_BASIS],
    evaluate: (scan): RuleResult[] => {
        const { kind, url } = scan.information;

        if (kind === "none" || url === undefined) {
            return [];
        }

        const page = informationPage(scan);

        if (page?.state !== "scanned") {
            return [{ state: "not-tested", values: { count: 1, reason: page?.reason ?? (page?.role === "document" ? "not-a-page" : "page-not-read"), url } }];
        }

        return page.baseline.violations.length === 0
            ? []
            : [
                  {
                      state: "found",
                      values: { count: page.baseline.violations.length, rules: page.baseline.violations.map((violation) => violation.id).join(", "), url },
                  },
              ];
    },
    fix: {
        change: {
            de: "Die gemeldeten Fehler im HTML der Seite mit den Informationen zur Barrierefreiheit beheben, etwa `alt` an `<img>`, ein `<label>` für jedes Feld oder `lang` an `<html>`, damit sie selbst in barrierefreier Form vorliegt. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Fix the reported errors in the HTML of the page with the accessibility information, for example `alt` on `<img>`, a `<label>` for each field or `lang` on `<html>`, so that the page itself is in an accessible form. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "html",
        requiresHumanReview: true,
        verify: {
            de: "Das Markup der Seite entspricht der Beschreibung der genannten Regeln in der Dokumentation von axe-core.",
            en: "The markup of the page matches the description of the named rules in the axe-core documentation.",
        },
    },
    group: "accessibility",
    id: "a11y-info-page-axe",
    kind: "measured",
    messages: {
        de: {
            observation: "Die Seite `{url}` mit den Informationen zur Barrierefreiheit zeigt bei der automatischen Prüfung {count} Fehler (`{rules}`).",
            recommendation: "Die Hürden auf dieser Seite zuerst beseitigen. § 14 Abs. 1 Nr. 2 BFSG spricht von einer barrierefreien Form.",
            title: "Die Seite mit den Informationen zur Barrierefreiheit ist selbst nicht barrierefrei",
        },
        en: {
            observation: "The page `{url}` with the accessibility information shows {count} {count:error|errors} in the automated check (`{rules}`).",
            recommendation: "Remove the barriers on this page first. § 14 Abs. 1 Nr. 2 BFSG speaks of an accessible form.",
            title: "The page with the accessibility information is not accessible itself",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "a11y-information-page",
};

export default a11yInfoPageAxe;
