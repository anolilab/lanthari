/**
 * The canary: runs the engine over the agreed sites and compares the finding keys with `canary/baseline.json`.
 *
 *   pnpm canary            exits 1 when a site shows a finding the baseline does not know (a rule change added findings)
 *   pnpm canary --update   rewrites the baseline after a person has reviewed the difference
 *   pnpm canary --ignore a11y,performance   reports the findings of those groups (by rule id prefix) without failing on them
 *   pnpm canary --ignore performance --gate performance-images-oversized   the same, but the rules named by --gate still fail
 *
 * A rule change that adds findings on the canary list fails until the baseline is updated on purpose. A run that had no
 * browser always fails, and never writes a baseline: its consent, accessibility and performance results would be missing. A consent check that ran in the
 * baseline and does not run now fails too, whatever the reason, until a person has reviewed it and updated the baseline. The baseline records
 * the consent checks that did not run; one written before that holds findings only, and there only a check with a finding counts as having run. A site
 * with no entry in the baseline has no consent gap on record, so each one fails until `--update` has written the entry. A report with no consent result
 * at all (no finding, no "not tested" row; the address led to another website) fails and writes no baseline, with `--update` as well.
 *
 * `--ignore` is for a run on a machine that is not the one the baseline was written on (the workflow on a GitHub runner):
 * the accessibility findings depend on its fonts and on how far the checks get before their deadline, and the page speed
 * findings on its processor, so they come and go from run to run. The other groups do not. `--gate` takes the rules inside an
 * ignored group that do not vary that way, such as the broken and the oversized images, which follow the page and not the machine.
 */
import { readFileSync, writeFileSync } from "node:fs";

import { callHttpEngine } from "../lunora/lib/engine";
import { gaps, storedFindings } from "../lunora/lib/findings";
import { baselineEntryOf, consentGapsOf, hasNoConsentResult, lostConsentChecks } from "./canary-lost-checks";
import { engineSecret } from "./dev-vars";

const ENGINE_URL = process.env["ENGINE_URL"] ?? "http://127.0.0.1:8090";
const { sites } = JSON.parse(readFileSync("canary/sites.json", "utf8")) as { sites: string[] };
const update = process.argv.includes("--update");
const ignoreAt = process.argv.indexOf("--ignore");
const gateAt = process.argv.indexOf("--gate");
const listAfter = (at: number): string[] => (at === -1 ? [] : (process.argv[at + 1] ?? "").split(",").filter((entry) => entry !== ""));
const ignoredGroups = listAfter(ignoreAt);
const gatedRules = listAfter(gateAt);
const isGated = (key: string): boolean => gatedRules.some((rule) => key === rule || key.startsWith(`${rule}|`));
const isIgnored = (key: string): boolean => !isGated(key) && ignoredGroups.some((group) => key.startsWith(`${group}-`));
const baseline: Record<string, { findings: string[]; notTested?: string[]; rulesVersion: number }> = (() => {
    try {
        return JSON.parse(readFileSync("canary/baseline.json", "utf8"));
    } catch {
        return {};
    }
})();
const next: typeof baseline = {};
let failed = false;
let isBaselineWritable = true;

for (const origin of sites) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- one site at a time, so the engine is not hit with every check at once
    const { report } = await callHttpEngine(fetch, ENGINE_URL, { locale: "de", origin, pinned: [] }, engineSecret());
    const keys = storedFindings(report).map((finding) => finding.key).sort();
    const known = new Set(baseline[origin]?.findings ?? []);
    const newKeys = keys.filter((key) => !known.has(key));
    const added = newKeys.filter((key) => !isIgnored(key));
    const addedIgnored = newKeys.filter((key) => isIgnored(key));
    const present = new Set(keys);
    const gone = [...known].filter((key) => !present.has(key));

    next[origin] = { findings: keys, notTested: consentGapsOf(gaps(report)), rulesVersion: report.rulesVersion };

    if (added.length > 0 && !update) {
        failed = true;
        console.error(`${origin}: ${added.length} finding(s) not in the baseline${baseline[origin] && baseline[origin].rulesVersion !== report.rulesVersion ? ` (rules version ${baseline[origin].rulesVersion} -> ${report.rulesVersion})` : ""}:\n  ${added.join("\n  ")}`);
    }

    console.log(`${origin}: ${keys.length} findings, ${added.length} new, ${gone.length} gone`);

    if (addedIgnored.length > 0) {
        console.log(`  new, not gating (${ignoredGroups.join(", ")}):\n    ${addedIgnored.join("\n    ")}`);
    }

    // A check that did not run (no browser, a refused page) shows as findings that are gone, so name what was not tested.
    if (gone.length > 0) {
        console.log(`  gone:\n    ${gone.join("\n    ")}`);
    }

    for (const gap of gaps(report)) {
        console.log(`  not tested: ${gap.ruleId} (${gap.reasonCode ?? "no reason code"})`);
    }

    // A site with no entry in the baseline has no consent gap on record, so every gap it shows now is a loss until a person has written the entry (`--update`).
    for (const { reason, ruleId } of lostConsentChecks(baselineEntryOf(baseline, origin), gaps(report))) {
        if (!update) {
            failed = true;
            console.error(`${origin}: ${ruleId} ran in the baseline and did not run now (${reason})`);
        }
    }

    // Not even a "not tested" row for a consent check: they were not run, and no gap names why (the address led to another website). Like a run without a browser, it
    // fails with `--update` too and writes no baseline, since the entry would drop the site's consent findings and read as if they had been fixed.
    if (hasNoConsentResult(report)) {
        console.error(`${origin}: the report holds no consent result, so the consent checks did not run (${gaps(report).map((gap) => gap.reasonCode ?? gap.ruleId).join(", ") || "no reason in the report"})`);
        failed = true;
        isBaselineWritable = false;
    }

    // Kept apart from the lost checks above: a run without a browser says nothing about consent, accessibility and page speed at once, and it must never write a baseline, which a reviewed `--update` of a lost consent check may.
    if (gaps(report).some((gap) => gap.reasonCode === "browser-unavailable")) {
        console.error(`${origin}: the engine had no browser for some checks, so this run says nothing about them`);
        failed = true;
        isBaselineWritable = false;
    }
}

if (update && isBaselineWritable) {
    writeFileSync("canary/baseline.json", `${JSON.stringify(next, null, 4)}\n`);
    console.log("baseline updated");
}

process.exit(failed ? 1 : 0);
