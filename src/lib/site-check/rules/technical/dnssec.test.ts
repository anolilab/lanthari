import { describe, expect, it } from "vitest";

import type { DnssecAnswer, DomainRecords } from "@/lib/site-check/http-types";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { goodHtml, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import dnssecMissing from "@/lib/site-check/rules/technical/dnssec-missing";
import dnssecOk from "@/lib/site-check/rules/technical/dnssec-ok";

const rules = [dnssecMissing, dnssecOk];

const SIGNED: DnssecAnswer = { algorithms: [13], digestTypes: [2], signed: true, status: "ok" };
const UNSIGNED: DnssecAnswer = { algorithms: [], digestTypes: [], signed: false, status: "ok" };
const FAILED: DnssecAnswer = { reason: "error", status: "failed" };

const START = goodHtml("", "<h1>Start</h1>");

const check = (domainRecords: DomainRecords | undefined) =>
    runRules(rules, scan([pageAt("/", START)], { domainRecords })).map((finding) => [finding.ruleId, finding.state, finding.severity]);

describe("dNSSEC DS record rules", () => {
    it("reports a domain with no DS record as low, and names the domain", () => {
        expect(check({ dnssec: UNSIGNED, domain: "example.test" })).toStrictEqual([["technical-dnssec-missing", "found", "low"]]);
        expect(runRules([dnssecMissing], scan([pageAt("/", START)], { domainRecords: { dnssec: UNSIGNED, domain: "example.test" } }))).toMatchObject([
            { values: { domain: "example.test" } },
        ]);
    });

    it("reports ok for a domain with a DS record", () => {
        expect(check({ dnssec: SIGNED, domain: "example.test" })).toStrictEqual([["technical-dnssec-ok", "ok", "ok"]]);
    });

    it("says not tested, never that there is no DS record, when the lookup gave no answer", () => {
        expect(check({ dnssec: FAILED, domain: "example.test" })).toStrictEqual([["technical-dnssec-missing", "not-tested", "low"]]);
    });

    it("says not tested for the free check's reason, once, and never that there is no DS record, when the run did not ask", () => {
        expect(check({ dnssec: { status: "not-asked" }, domain: "example.test" })).toStrictEqual([["technical-dnssec-missing", "not-tested", "low"]]);
        expect(runRules(rules, scan([pageAt("/", START)], { domainRecords: { dnssec: { status: "not-asked" }, domain: "example.test" } }))).toMatchObject([
            { values: { reason: "not-in-free-check" } },
        ]);
    });

    it("says nothing when the lookup was not made", () => {
        expect(check(undefined)).toStrictEqual([]);
        expect(check({ domain: "example.test" })).toStrictEqual([]);
    });

    it("passes the catalog checks of both rules", () => {
        expect(catalogProblems(dnssecMissing, [{ domain: "example.test" }])).toStrictEqual([]);
        expect(catalogProblems(dnssecOk, [{ domain: "example.test" }])).toStrictEqual([]);
    });
});
