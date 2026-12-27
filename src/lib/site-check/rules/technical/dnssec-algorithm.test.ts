import { describe, expect, it } from "vitest";

import type { DnssecAnswer, DomainRecords } from "@/lib/site-check/http-types";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { goodHtml, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import dnssecAlgorithmLegacy from "@/lib/site-check/rules/technical/dnssec-algorithm-legacy";
import dnssecAlgorithmsInfo from "@/lib/site-check/rules/technical/dnssec-algorithms";

const rules = [dnssecAlgorithmLegacy, dnssecAlgorithmsInfo];

const signed = (algorithms: number[], digestTypes: number[]): DnssecAnswer => {
    return { algorithms, digestTypes, signed: true, status: "ok" };
};

const check = (dnssec: DnssecAnswer | undefined) =>
    runRules(
        rules,
        scan([pageAt("/", goodHtml())], { domainRecords: { ...(dnssec !== undefined && { dnssec }), domain: "example.test" } satisfies DomainRecords }),
    );
const summary = (dnssec: DnssecAnswer | undefined) => check(dnssec).map((finding) => [finding.ruleId, finding.state, finding.severity]);

describe("dNSSEC algorithm rules", () => {
    it("reports RSASHA1 and its NSEC3 variant, DSA, RSAMD5, RSASHA512 and GOST as low, and names them", () => {
        for (const algorithm of [1, 3, 5, 6, 7, 10, 12]) {
            expect(summary(signed([algorithm], [2]))).toStrictEqual([["technical-dnssec-algorithm-legacy", "found", "low"]]);
        }

        expect(check(signed([5], [2]))).toMatchObject([{ values: { domain: "example.test", legacy: "RSASHA1 (5)", used: "RSASHA1 (5), SHA-256 (2)" } }]);
    });

    it("reports a DS record with only a SHA-1 digest, with a current algorithm, naming the digest", () => {
        expect(check(signed([13], [1]))).toMatchObject([{ ruleId: "technical-dnssec-algorithm-legacy", values: { legacy: "SHA-1 (1)" } }]);
    });

    it("does not report a rollover: a legacy algorithm or digest next to a current one", () => {
        expect(summary(signed([5, 13], [1, 2]))).toStrictEqual([["technical-dnssec-algorithms", "ok", "ok"]]);
    });

    it("gives only the information for current algorithms, with the algorithms named", () => {
        for (const algorithm of [8, 13, 14, 15, 16]) {
            expect(summary(signed([algorithm], [2]))).toStrictEqual([["technical-dnssec-algorithms", "ok", "ok"]]);
        }

        expect(check(signed([13], [2, 4]))).toMatchObject([{ severity: "ok", values: { used: "ECDSAP256SHA256 (13), SHA-256 (2), SHA-384 (4)" } }]);
    });

    it("says nothing for an unsigned domain, for a signed one whose DS text could not be read, and for a failed lookup", () => {
        expect(summary({ algorithms: [], digestTypes: [], signed: false, status: "ok" })).toStrictEqual([]);
        expect(summary(signed([], []))).toStrictEqual([]);
        expect(summary({ reason: "timeout", status: "failed" })).toStrictEqual([]);
        expect(summary(undefined)).toStrictEqual([]);
    });

    it("names the algorithms 17, 18, 19 and 23, and gives no quantum note for a domain that uses ML-DSA-44 or its Merkle tree variant", () => {
        expect(check(signed([13], [0]))).toMatchObject([{ ruleId: "technical-dnssec-algorithm-legacy", values: { legacy: "Reserved (0)" } }]);
        expect(check(signed([17], [2]))).toMatchObject([{ values: { used: "SM2SM3 (17), SHA-256 (2)" } }]);
        expect(summary(signed([18], [2]))).toStrictEqual([]);
        expect(summary(signed([19], [2]))).toStrictEqual([]);
        expect(check(signed([23], [2]))).toMatchObject([{ values: { used: "ECC-GOST12 (23), SHA-256 (2)" } }]);
    });

    it("never makes the quantum note a finding: the information rule has the severity ok", () => {
        expect(dnssecAlgorithmsInfo.severity).toBe("ok");
    });

    it("passes the catalog checks of both rules", () => {
        expect(catalogProblems(dnssecAlgorithmLegacy, [{ domain: "example.test", legacy: "RSASHA1 (5)", used: "RSASHA1 (5), SHA-256 (2)" }])).toStrictEqual([]);
        expect(catalogProblems(dnssecAlgorithmsInfo, [{ domain: "example.test", used: "ECDSAP256SHA256 (13), SHA-256 (2)" }])).toStrictEqual([]);
    });
});
