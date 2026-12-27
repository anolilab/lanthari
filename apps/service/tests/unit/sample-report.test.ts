import { describe, expect, it } from "vitest";

import { SAMPLE_REPORT } from "../../src/content/sample-report";

describe("sample report", () => {
    it("reads through the report parser, groups its findings and shows a gap and a not-applicable rule", () => {
        expect(SAMPLE_REPORT).toBeDefined();
        expect(SAMPLE_REPORT?.findings.map((finding) => finding.severity)).toEqual(["high", "medium", "medium", "low"]);
        expect(SAMPLE_REPORT?.notTested).toHaveLength(1);
        expect(SAMPLE_REPORT?.notApplicable).toBe(1);
    });
});
