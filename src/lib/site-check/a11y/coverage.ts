import type { A11yRuleMeta } from "@/lib/site-check/a11y/types";
import type { WcagCriterion } from "@/lib/site-check/a11y/wcag-criteria";
import { WCAG21_CRITERIA, WCAG22_CRITERIA } from "@/lib/site-check/a11y/wcag-criteria";

/**
 * How much of WCAG the automated rules can speak to, computed from the rule metadata of the axe version that ran, never
 * from a hand count. A criterion counts as having an automated rule when at least one rule carries one of the five
 * WCAG version tags and the criterion's tag, or when a browser probe measures part of it (`PROBE_CRITERIA`). That says a rule is tagged to the criterion, not that the criterion is
 * fully tested: a rule often checks one aspect of it.
 */

/**
 * The criteria the browser probes (`a11y/probes.server.ts`) measure in part, besides the ones axe-core's rules carry a tag for:
 * 1.4.10 reflow, 1.4.12 text spacing, 2.4.3 focus order and 2.4.7 focus visible. Like a tagged rule, a probe covers an aspect of its
 * criterion and not the whole: what stays for a person is in the criterion's guide (`manual-criteria.ts`).
 */
const PROBE_CRITERIA: ReadonlyArray<string> = ["1.4.10", "1.4.12", "2.4.3", "2.4.7"];

/** The tags of the two passes. Each axe rule has exactly one of them, or it is not tied to a WCAG level. */
const BASELINE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] as const;
const WCAG22_TAGS = ["wcag22aa"] as const;
const WCAG_TAGS: ReadonlySet<string> = new Set([...BASELINE_TAGS, ...WCAG22_TAGS]);

const CRITERION_TAG = /^wcag(\d)(\d)(\d{1,2})$/;

/** `wcag111` is 1.1.1 and `wcag1412` is 1.4.12: principle and guideline are one digit each, the rest is the criterion. */
const criterionOfTag = (tag: string): string | undefined => {
    const match = CRITERION_TAG.exec(tag);

    return match ? `${match[1] ?? ""}.${match[2] ?? ""}.${match[3] ?? ""}` : undefined;
};

/** Rules that axe does not run by default or that it has retired do not count as coverage. */
const isCounted = (rule: A11yRuleMeta): boolean =>
    !rule.tags.includes("experimental") && !rule.tags.includes("deprecated") && rule.tags.some((tag) => WCAG_TAGS.has(tag));

/**
 * The WCAG criteria a rule is tagged to, from the ones in the data file (so a tag for a level AAA criterion gives
 * nothing). Empty for a rule that is not tied to WCAG, such as a best-practice rule.
 */
const criteriaOfRule = (rule: A11yRuleMeta): string[] => {
    if (!isCounted(rule)) {
        return [];
    }

    const known = new Set(WCAG22_CRITERIA.map((entry) => entry.id));

    return rule.tags.map((tag) => criterionOfTag(tag)).filter((id): id is string => id !== undefined && known.has(id));
};

interface Coverage {
    /** How many criteria have at least one automated rule. */
    automated: number;
    /** The same for the WCAG 2.1 baseline. */
    baselineAutomated: number;
    baselineTotal: number;
    /** The criteria with no automated rule, in the order of the data file. */
    notAutomated: WcagCriterion[];
    total: number;
}

const computeCoverage = (rules: ReadonlyArray<A11yRuleMeta>): Coverage => {
    const tagged = new Set([...rules.flatMap((rule) => criteriaOfRule(rule)), ...PROBE_CRITERIA]);
    const notAutomated = WCAG22_CRITERIA.filter((entry) => !tagged.has(entry.id));

    return {
        automated: WCAG22_CRITERIA.length - notAutomated.length,
        baselineAutomated: WCAG21_CRITERIA.filter((entry) => tagged.has(entry.id)).length,
        baselineTotal: WCAG21_CRITERIA.length,
        notAutomated,
        total: WCAG22_CRITERIA.length,
    };
};

/** The list as one line for a report: `1.2.1 Audio-only and Video-only (Prerecorded), 1.2.3 …`. */
const criteriaLine = (criteria: ReadonlyArray<WcagCriterion>): string => criteria.map((entry) => `${entry.id} ${entry.title}`).join(", ");

export type { Coverage };
export { BASELINE_TAGS, computeCoverage, criteriaLine, criteriaOfRule, criterionOfTag, WCAG22_TAGS };
