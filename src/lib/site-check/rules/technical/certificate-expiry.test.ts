import { describe, expect, it } from "vitest";

import type { CertificateInfo } from "@/lib/site-check/http-types";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import certificateExpiry from "@/lib/site-check/rules/technical/certificate-expiry";
import certificateExpiryOk from "@/lib/site-check/rules/technical/certificate-expiry-ok";
import { DAY_MS } from "@/lib/site-check/rules/technical/expiry";
import { runRules } from "@/lib/site-check/rules/run-rules";

const NOW = Date.parse("2026-12-05T12:00:00Z");

/** A certificate that lives `lifetimeDays` and has `leftDays` left on the day of the scan. */
const certificate = (lifetimeDays: number, leftDays: number): CertificateInfo => {
    return {
        issuer: "Example CA",
        validFrom: new Date(NOW + (leftDays - lifetimeDays) * DAY_MS).toISOString(),
        validTo: new Date(NOW + leftDays * DAY_MS).toISOString(),
    };
};

const scanWith = (info: CertificateInfo | undefined) => scan([pageAt("/", goodHtml(), { certificate: info })], { checkedAt: new Date(NOW).toISOString() });

const check = (info: CertificateInfo | undefined) => [...runRules([certificateExpiry], scanWith(info)), ...runRules([certificateExpiryOk], scanWith(info))];

describe("technical-certificate-expiry", () => {
    it("is silent for a 90-day certificate with 40 days left, and states the end date as ok", () => {
        const findings = check(certificate(90, 40));

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({ ruleId: "technical-certificate-expiry-ok", severity: "ok", state: "ok", values: { date: "2027-01-14" } });
    });

    it("reports medium for a 90-day certificate with 20 days left", () => {
        const findings = check(certificate(90, 20));

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({
            kind: "measured",
            ruleId: "technical-certificate-expiry",
            severity: "medium",
            state: "found",
            values: { date: "2026-12-25" },
        });
    });

    it("reports high for a 90-day certificate with 5 days left", () => {
        const findings = check(certificate(90, 5));

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({ ruleId: "technical-certificate-expiry", severity: "high", state: "found", values: { date: "2026-12-10" } });
    });

    it("does not flag a 6-day certificate with 2 days left, because that is its normal rhythm", () => {
        expect(check(certificate(6, 2))).toStrictEqual([]);
        expect(check(certificate(6, 1))).toHaveLength(1);
    });

    it("keeps the limits strict: exactly 21 days and exactly a third of the lifetime are not flagged", () => {
        expect(check(certificate(90, 21))).toStrictEqual([]);
        expect(check(certificate(63, 21))).toStrictEqual([]);
    });

    it("reports a certificate that has already ended as high", () => {
        expect(check(certificate(90, -1))[0]).toMatchObject({ ruleId: "technical-certificate-expiry", severity: "high" });
    });

    it("is silent when the start page came without a certificate or with dates that make no sense", () => {
        expect(check(undefined)).toStrictEqual([]);
        expect(check({ issuer: "", validFrom: "2026-12-10T00:00:00.000Z", validTo: "2026-12-01T00:00:00.000Z" })).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(certificateExpiry, [{ date: "2026-12-25", url: "https://example.test/" }])).toStrictEqual([]);
        expect(catalogProblems(certificateExpiryOk, [{ date: "2027-01-14", url: "https://example.test/" }])).toStrictEqual([]);
    });
});
