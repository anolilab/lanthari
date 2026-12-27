import { describe, expect, it } from "vitest";

import { areaContext } from "@/lib/site-check/legal-area";
import { toJsonReport } from "@/lib/site-check/report/json";
import { buildReport } from "@/lib/site-check/report/model";
import { effectiveArea } from "@/lib/site-check/rules/area-decisions";
import { ORIGIN, scan } from "@/lib/site-check/rules/seo/fixtures";
import { runRules } from "@/lib/site-check/rules/run-rules";
import exposedRepository from "@/lib/site-check/rules/technical/exposed-repository";
import { LOCALES } from "@/lib/site-check/types";

/**
 * The source of the exposed-files rules by country: GDPR Art. 32 for a German or Austrian site, DSG Art. 8 with DSV Art. 1 to 3 for a Swiss site whose Swiss rules are on (the report swaps
 * the source as it does for the accessibility rules). The rule runs in all three areas and its text names no law.
 */

const probe = scan([], { exposedFiles: { entries: [{ kind: "repository", outcome: "found", path: "/.git/HEAD" }], origin: ORIGIN } });

const basisOf = (area: "at" | "ch" | "de", areaRules: Array<"at" | "ch">, locale: "de" | "en"): string[] => {
    const context = areaContext({ area, areaRules });
    const results = runRules([exposedRepository], probe, context);
    const report = toJsonReport(
        buildReport(results, {
            area: effectiveArea(context),
            locale,
            pagesChecked: 1,
            rules: [exposedRepository],
            scannedOn: "2026-12-21",
            site: "example.test",
        }),
    );

    expect(report.findings.map((finding) => finding.ruleId)).toStrictEqual(["technical-exposed-repository"]);

    return report.sources.map((source) => source.reference);
};

describe("the source of the exposed-files rules", () => {
    it.each(LOCALES)("is GDPR Art. 32 for a German and an Austrian site, and for a Swiss site while its Swiss rules are off (%s)", (locale) => {
        for (const references of [
            basisOf("de", [], locale),
            basisOf("at", [], locale),
            basisOf("at", ["at"], locale),
            basisOf("ch", [], locale),
            basisOf("ch", ["at"], locale),
        ]) {
            expect(references.join(" ")).toMatch(locale === "de" ? /DSGVO Art\. 32/ : /GDPR Art\. 32/);
            expect(references.join(" ")).not.toMatch(/DSG Art\. 8|DSG \(Federal/);
        }
    });

    it.each(LOCALES)("is DSG Art. 8 with DSV Art. 1 to 3 for a Swiss site with its Swiss rules on, and names no GDPR article (%s)", (locale) => {
        const references = basisOf("ch", ["ch"], locale).join(" ");

        expect(references).toMatch(
            locale === "de"
                ? /DSG Art\. 8 Abs\. 1 und 2 \(SR 235\.1, Stand 7\. Juli 2025\) mit DSV Art\. 1 bis 3 \(SR 235\.11, Stand 1\. Dezember 2025\)/
                : /DSG \(Federal Act on Data Protection\) Art\. 8 paras\. 1 and 2 \(SR 235\.1, as of 7 July 2025\) with DSV/,
        );
        expect(references).not.toMatch(/DSGVO|GDPR/);
    });

    it("runs in every area: the finding is reported for Germany, Austria and Switzerland alike", () => {
        for (const area of ["de", "at", "ch"] as const) {
            expect(
                runRules([exposedRepository], probe, areaContext({ area })).map((result) => result.state),
                area,
            ).toStrictEqual(["found"]);
        }
    });
});
