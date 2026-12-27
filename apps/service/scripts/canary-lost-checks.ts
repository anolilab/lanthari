import type { EngineReport } from "../lunora/lib/findings";

const isConsent = (ruleId: string): boolean => ruleId.startsWith("consent-");

/** The consent checks that did not run, for the baseline: what a later run is measured against. */
export const consentGapsOf = (gaps: EngineReport["notTested"]): string[] =>
    [...new Set(gaps.filter((gap) => isConsent(gap.ruleId)).map((gap) => gap.ruleId))].sort();

/**
 * True when the report holds no result of any consent check, not even a row saying one was not tested. Then the consent checks were not
 * run at all, for a reason that leaves no gap to name: the address led to another website (`technical-site-elsewhere`, the only row of
 * such a report), so nothing was read. A run that kept its consent checks but could not finish them shows a gap for each, and
 * `lostConsentChecks` names those. A site that was read always gives a consent result: a rule that needs the banner reports "not tested"
 * when none was recognised, and `consent-button-values` reports what the banner's buttons say.
 */
export const hasNoConsentResult = (report: Pick<EngineReport, "findings" | "notTested">): boolean =>
    !report.findings.some((finding) => isConsent(finding.ruleId)) && !report.notTested.some((gap) => isConsent(gap.ruleId));

/**
 * The consent checks that ran in the baseline and did not run now, with the reason code the report gives. A check that did not run shows
 * only as findings that are gone, which reads like a fix. A baseline that recorded its gaps (`notTested`) says which checks did not run
 * then, so every other consent gap now is a loss. An older baseline holds findings only, and there only a check with a finding is known to have run.
 */
export const lostConsentChecks = (
    baseline: { findings: readonly string[]; notTested?: readonly string[] | undefined },
    gaps: EngineReport["notTested"],
): { reason: string; ruleId: string }[] =>
    gaps
        .filter((gap) => {
            if (!isConsent(gap.ruleId)) {
                return false;
            }

            return baseline.notTested === undefined
                ? baseline.findings.some((key) => key === gap.ruleId || key.startsWith(`${gap.ruleId}|`))
                : !baseline.notTested.includes(gap.ruleId);
        })
        .map((gap) => ({ reason: gap.reasonCode ?? "no reason code", ruleId: gap.ruleId }));

/**
 * The baseline entry a site is measured against. A site with no entry has no consent gap on record, so it reads as an entry that holds no finding and no gap:
 * every consent gap it shows is then a loss until a person has written the entry (`--update`).
 */
export const baselineEntryOf = <Entry extends { findings: readonly string[]; notTested?: readonly string[] | undefined }>(baseline: Readonly<Record<string, Entry>>, origin: string): Entry | { findings: []; notTested: [] } =>
    baseline[origin] ?? { findings: [], notTested: [] };
