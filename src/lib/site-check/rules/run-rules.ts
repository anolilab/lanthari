import type { AreaContext, LegalArea } from "@/lib/site-check/legal-area";
import { areaContext } from "@/lib/site-check/legal-area";
import { ruleRunsIn } from "@/lib/site-check/rules/area-decisions";
import type { Finding, RuleDefinition, RuleResult } from "@/lib/site-check/types";
import { toFinding } from "@/lib/site-check/types";

/**
 * What a rule outside the site's legal area reports instead of its observation: one "not applicable" result with the reason
 * `law-elsewhere` and the area, in the values the report words it from. The rule's `evaluate` is not called, so nothing of the
 * site is read for a law that does not bind it, and the rule is shown in the "not tested" list, never hidden.
 */
const lawElsewhere = (area: LegalArea, note: string | undefined): RuleResult => {
    return { state: "not-applicable", values: { area, reason: "law-elsewhere", ...(note !== undefined && { note }) } };
};

/**
 * Runs the rules on an input. `context.area` is the site's legal area; without a context, or at `de`, every rule runs as it always did, so a
 * report of a site that has no area is the report made before the setting existed. A rule that does not apply in the area
 * (`rules/area-decisions.ts`) is reported as not applicable and not evaluated. `context.areaRules` are the countries whose own rules
 * are switched on; an area-only rule (`onlyIn`) that does not run is skipped without a trace, with no row of its own. `context.euTarget` is the owner's
 * statement of a Swiss site that it is offered to people in the EU or observes them: the GDPR rules then run too (`ruleRunsIn`).
 */
const runRules = <Input>(rules: ReadonlyArray<RuleDefinition<Input>>, input: Input, context: AreaContext = areaContext()): Finding[] =>
    rules.flatMap((rule) => {
        if (ruleRunsIn(rule, context)) {
            return rule.evaluate(input).map((result) => toFinding(rule, result));
        }

        return rule.onlyIn === undefined ? [toFinding(rule, lawElsewhere(context.area, rule.elsewhereNote))] : [];
    });

export { runRules };
