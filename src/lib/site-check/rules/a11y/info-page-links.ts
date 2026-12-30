import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { INFORMATION_BASIS } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * A01, part 3: the accessibility information is reachable from the selected pages. Read off the links in the markup the
 * server sent, so a link that a script adds is not seen, which is why this is a heuristic. When no selected page could
 * be read, the check is not tested. It is also not tested when the holder is a terms page that was not read (a check that follows robots.txt did not ask for it): that page
 * may hold the section or not, and "not linked from every page" would name a page nobody read as the accessibility information.
 */

const a11yInfoPageLinks: RuleDefinition<AccessibilityScan> = {
    basis: [INFORMATION_BASIS],
    evaluate: ({ information }): RuleResult[] => {
        if (information.kind === "none" || information.url === undefined) {
            return [];
        }

        // The terms page stands as the holder without its text being read (`information-page.ts`): its text is what says it is the information.
        if (information.linkable === 0 || (information.kind === "terms-section" && information.authorityNamed === undefined)) {
            return [{ state: "not-tested", values: { count: 0, reason: "page-not-read", url: information.url } }];
        }

        return information.linkedFrom < information.linkable
            ? [{ state: "found", values: { linkable: information.linkable, linked: information.linkedFrom, url: information.url } }]
            : [];
    },
    fix: {
        change: {
            de: "Den Link auf die Informationen zur Barrierefreiheit als `<a href>` in die gemeinsame Vorlage des `<footer>` setzen, damit jede Seite ihn trägt. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Put the link to the accessibility information as an `<a href>` in the shared template of the `<footer>`, so that every page carries it. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "html",
        requiresHumanReview: true,
        verify: {
            de: "Im Quelltext jeder Seite steht im `<footer>` ein `<a>`, dessen `href` auf die Seite mit den Informationen zur Barrierefreiheit zeigt.",
            en: "In the source of every page, the `<footer>` holds an `<a>` whose `href` points to the page with the accessibility information.",
        },
    },
    group: "accessibility",
    id: "a11y-info-page-links",
    kind: "heuristic",
    messages: {
        de: {
            observation: "`{url}` ist nur von {linked} der {linkable} gelesenen ausgewählten Seiten aus verlinkt.",
            recommendation: "Den Link zu den Informationen zur Barrierefreiheit auf jeder Seite anbieten, zum Beispiel im Fuß.",
            title: "Die Informationen zur Barrierefreiheit sind nicht von jeder Seite aus verlinkt",
        },
        en: {
            observation: "`{url}` is linked from only {linked} of the {linkable} selected pages that were read.",
            recommendation: "Offer the link to the accessibility information on every page, for example in the footer.",
            title: "The accessibility information is not linked from every page",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: "a11y-information-page",
};

export default a11yInfoPageLinks;
