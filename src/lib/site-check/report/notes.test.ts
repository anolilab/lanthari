import { describe, expect, it } from "vitest";

import { buildReport } from "@/lib/site-check/report/model";
import { SAMPLE_PAGES_CHECKED, SAMPLE_SCANNED_ON, SAMPLE_SITE, sampleFindings, sampleRules, sampleSteps } from "@/lib/site-check/report/sample";
import { CONSENT_RULES_NOTE } from "@/lib/site-check/rules/consent/notice";
import { KEYWORD_CHECK_NOTICE } from "@/lib/site-check/rules/legal/notice";
import type { Group } from "@/lib/site-check/types";

const reportOf = (groups: ReadonlyArray<Group>, locale: "de" | "en" = "de") =>
    buildReport(
        sampleFindings.filter((finding) => groups.includes(finding.group)),
        { locale, pagesChecked: SAMPLE_PAGES_CHECKED, rules: sampleRules, scannedOn: SAMPLE_SCANNED_ON, site: SAMPLE_SITE, steps: sampleSteps },
    );

describe("report notes", () => {
    it("carries the keyword-search notice when the legal group has a result", () => {
        expect(reportOf(["legal-pages"]).notes).toStrictEqual([{ group: "legal-pages", text: KEYWORD_CHECK_NOTICE.de }]);
    });

    it("carries the rules header and the Digital Omnibus note when the consent group has a result", () => {
        const { notes } = reportOf(["consent"], "en");

        expect(notes).toHaveLength(2);
        expect(notes.every((note) => note.group === "consent")).toBe(true);
        expect(notes.map((note) => note.text)).toContain(CONSENT_RULES_NOTE.en);
    });

    it("carries no note for groups that need none", () => {
        expect(reportOf(["seo", "technical"]).notes).toStrictEqual([]);
    });
});
