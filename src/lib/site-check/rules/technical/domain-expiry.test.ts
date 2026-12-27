import { describe, expect, it } from "vitest";

import type { DomainExpiry } from "@/lib/site-check/http-types";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import domainExpiry from "@/lib/site-check/rules/technical/domain-expiry";
import domainExpiryOk from "@/lib/site-check/rules/technical/domain-expiry-ok";
import { DAY_MS } from "@/lib/site-check/rules/technical/expiry";
import { runRules } from "@/lib/site-check/rules/run-rules";

const NOW = Date.parse("2026-12-05T12:00:00Z");

const inDays = (days: number): DomainExpiry => {
    return { domain: "example.test", expiresOn: new Date(NOW + days * DAY_MS).toISOString(), status: "found" };
};

const check = (lookup: DomainExpiry | undefined) => {
    const input = scan([pageAt("/", goodHtml())], { checkedAt: new Date(NOW).toISOString(), domainExpiry: lookup });

    return [...runRules([domainExpiry], input), ...runRules([domainExpiryOk], input)];
};

describe("technical-domain-expiry", () => {
    it("states the date as ok when the registration runs more than 60 days", () => {
        expect(check(inDays(200))).toMatchObject([
            { ruleId: "technical-domain-expiry-ok", severity: "ok", values: { date: "2027-06-23", domain: "example.test" } },
        ]);
    });

    it("reports medium under 60 days and high under 14 days", () => {
        expect(check(inDays(40))).toMatchObject([{ ruleId: "technical-domain-expiry", severity: "medium", state: "found", values: { date: "2027-01-14" } }]);
        expect(check(inDays(10))).toMatchObject([{ ruleId: "technical-domain-expiry", severity: "high", state: "found" }]);
    });

    it("gives no observation when the registry publishes no date, as for .de", () => {
        expect(check({ domain: "example.de", status: "no-date" })).toStrictEqual([]);
    });

    it("reports a lookup that failed as not tested and not as a finding", () => {
        const [result] = check({ domain: "example.test", reason: "timeout", status: "failed" });

        expect(result).toMatchObject({ ruleId: "technical-domain-expiry", state: "not-tested", values: { reason: "lookup-failed", url: "example.test" } });
    });

    it("is silent without a lookup, as in the public check", () => {
        expect(check(undefined)).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(domainExpiry, [{ date: "2027-01-14", domain: "example.test" }])).toStrictEqual([]);
        expect(catalogProblems(domainExpiryOk, [{ date: "2027-06-23", domain: "example.test" }])).toStrictEqual([]);
    });
});
