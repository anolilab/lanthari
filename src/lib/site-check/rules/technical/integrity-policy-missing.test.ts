import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, HTML_HEADERS, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import integrityPolicyMissing from "@/lib/site-check/rules/technical/integrity-policy-missing";
import integrityPolicyOk from "@/lib/site-check/rules/technical/integrity-policy-ok";
import { runRules } from "@/lib/site-check/rules/run-rules";

const withHeaders = (headers: Record<string, string> = {}) => scan([pageAt("/", goodHtml(), { headers: { ...HTML_HEADERS, ...headers } })]);

const idsFor = (headers?: Record<string, string>): string[] =>
    runRules([integrityPolicyMissing, integrityPolicyOk], withHeaders(headers)).map((finding) => finding.ruleId);

describe("technical-integrity-policy-missing", () => {
    it("reports a start page without either header as low and measured", () => {
        const findings = runRules([integrityPolicyMissing], withHeaders());

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({
            group: "technical",
            kind: "measured",
            needsLegalReview: false,
            ruleId: "technical-integrity-policy-missing",
            severity: "low",
            state: "found",
            stepKey: "technical-basics",
            values: { url: `${ORIGIN}/` },
        });
    });

    it("treats an empty header as missing", () => {
        expect(idsFor({ "integrity-policy": "  " })).toStrictEqual(["technical-integrity-policy-missing"]);
    });

    it("stays silent when the policy or its report-only form is sent", () => {
        expect(idsFor({ "integrity-policy": "blocked-destinations=(script)" })).not.toContain("technical-integrity-policy-missing");
        expect(idsFor({ "integrity-policy-report-only": "blocked-destinations=(script), endpoints=(e)" })).toStrictEqual([]);
    });

    it("reports not tested when the start page did not answer", () => {
        const findings = runRules([integrityPolicyMissing], scan([], { incomplete: [{ reason: "timeout", role: "start", url: `${ORIGIN}/` }] }));

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({ state: "not-tested", values: { reason: "timeout" } });
    });

    it("has a complete catalog that does not call a missing header a vulnerability", () => {
        expect(catalogProblems(integrityPolicyMissing, [{ url: `${ORIGIN}/` }])).toStrictEqual([]);
        expect(integrityPolicyMissing.messages.en.observation).toContain("not a vulnerability");
        expect(integrityPolicyMissing.messages.en.observation).toContain("Integrity-Policy-Report-Only");
        expect(integrityPolicyMissing.messages.en.observation).toContain("`integrity` attribute");
    });
});

describe("technical-integrity-policy-ok", () => {
    it("reports ok with the listed destinations when script is blocked", () => {
        const findings = runRules(
            [integrityPolicyOk],
            withHeaders({ "integrity-policy": "blocked-destinations=(script style), endpoints=(integrity-endpoint)" }),
        );

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({
            ruleId: "technical-integrity-policy-ok",
            severity: "ok",
            state: "ok",
            values: { destinations: "script, style", url: `${ORIGIN}/` },
        });
    });

    it("merges the lists of repeated headers", () => {
        expect(
            runRules([integrityPolicyOk], withHeaders({ "integrity-policy": "blocked-destinations=(style), blocked-destinations=(script)" }))[0]?.values,
        ).toMatchObject({
            destinations: "style, script",
        });
    });

    it("stays silent for style only, for other tokens, for a malformed list, for the report-only form and without the header", () => {
        for (const value of [
            "blocked-destinations=(style)",
            "blocked-destinations=(image)",
            "blocked-destinations=script",
            "blocked-destinations=()",
            "endpoints=(script)",
            "xblocked-destinations=(script)",
            "blocked-destinations=(Script)",
        ]) {
            expect(idsFor({ "integrity-policy": value }), value).toStrictEqual([]);
        }

        expect(idsFor({ "integrity-policy-report-only": "blocked-destinations=(script)" })).toStrictEqual([]);
    });

    it("gives the missing rule the header-less page only", () => {
        expect(idsFor()).toStrictEqual(["technical-integrity-policy-missing"]);
        expect(idsFor({ "integrity-policy": "blocked-destinations=(script)" })).toStrictEqual(["technical-integrity-policy-ok"]);
    });

    it("leaves the not tested result to the missing rule", () => {
        expect(runRules([integrityPolicyOk], scan([], { incomplete: [{ reason: "timeout", role: "start", url: `${ORIGIN}/` }] }))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(integrityPolicyOk, [{ destinations: "script", url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
