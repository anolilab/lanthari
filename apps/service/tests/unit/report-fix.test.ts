import { describe, expect, it } from "vitest";

import { readFix, readReport } from "../../lunora/lib/report";

const fix = { change: "Send the header.", examples: [{ code: "Strict-Transport-Security: max-age=31536000", language: "http" }], location: "server", requiresHumanReview: true, verify: "The response carries it." };

describe(readFix, () => {
    it("keeps a recipe in the engine's shape", () => {
        expect(readFix(fix)).toStrictEqual(fix);
    });

    it("drops what is not one, and keeps at most two usable examples", () => {
        expect(readFix(undefined)).toBeUndefined();
        expect(readFix({ ...fix, change: "" })).toBeUndefined();
        expect(readFix({ ...fix, verify: 42 })).toBeUndefined();
        expect(readFix({ ...fix, change: "x".repeat(2001) })).toBeUndefined();
        expect(readFix({ ...fix, examples: [{ code: "a", language: "html" }, { code: 1 }, { code: "b", language: "http" }, { code: "c", language: "http" }] })?.examples).toStrictEqual([{ code: "a", language: "html" }]);
        expect(readFix({ ...fix, requiresHumanReview: "yes" })?.requiresHumanReview).toBe(false);
    });

    it("leaves a report stored before recipes without one", () => {
        const report = {
            counts: { high: 0, low: 0, medium: 1, ok: 0, total: 1 },
            findings: [{ group: "technical", id: "TE1", observation: "x", ruleId: "r", severity: "medium", state: "found", title: "t" }],
            notTested: [],
            pagesChecked: 1,
            rulesVersion: 4,
            scannedOn: "2026-12-04",
            schemaVersion: 1,
        };

        expect(readReport(JSON.stringify(report))?.findings[0]?.fix).toBeUndefined();
        expect(readReport(JSON.stringify({ ...report, findings: [{ ...report.findings[0], fix }] }))?.findings[0]?.fix).toStrictEqual(fix);
    });
});
