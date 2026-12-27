import type { AccessibilityScan, StatementParts } from "@/lib/site-check/a11y/types";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * What the rules about the parts of a statement share (A01, parts 5 to 8): one word search over the text of the page that holds the accessibility
 * information, one rule per part. A part counts as found when a word for it was found, which says nothing about whether the part is written well or
 * is the right one. A miss is worded as not found by text search, never as proof that the part is absent, and it is not tested at all when it would prove
 * nothing: the accessibility scan did not run (a finding with no page would otherwise read as settled and fixed), the page was not read or was cut at the size
 * limit, it is no HTML, it is too short or not about accessibility or built by a script, or it links to a document about accessibility that is not read
 * (`partsGap`). A part that has a word is silent whatever the gap says.
 *
 * The facts come from `information-page.ts`. A scan without them (a ticket of another version) is not tested either.
 */

type PartRule = Omit<RuleDefinition<AccessibilityScan>, "evaluate" | "group" | "kind" | "needsLegalReview" | "severity" | "stepKey">;

const evaluatePart =
    (part: keyof StatementParts) =>
    ({ information, notRun }: AccessibilityScan): RuleResult[] => {
        if (notRun !== undefined) {
            return [{ state: "not-tested", values: { count: 0, reason: notRun, url: "" } }];
        }

        if (information.kind === "none" || information.url === undefined) {
            return [];
        }

        if (information.parts?.[part] === true) {
            return [];
        }

        const unread = information.parts === undefined ? "page-not-read" : undefined;
        const reason = information.partsGap ?? (information.truncated ? "truncated" : unread);

        return reason === undefined
            ? [{ state: "not-found-by-text-search", values: { url: information.url } }]
            : [{ state: "not-tested", values: { count: 1, reason, url: information.url } }];
    };

/** A rule for one part: a heuristic, low, for legal review, in the group and step of the other parts of A01. */
const partRule = (part: keyof StatementParts, rule: PartRule): RuleDefinition<AccessibilityScan> => {
    return {
        ...rule,
        evaluate: evaluatePart(part),
        group: "accessibility",
        kind: "heuristic",
        needsLegalReview: true,
        severity: "low",
        stepKey: "a11y-information-page",
    };
};

export default partRule;
