import { describe, expect, it } from "vitest";

import type { DnsAnswer, DomainRecords } from "@/lib/site-check/http-types";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { goodHtml, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import caaMissing from "@/lib/site-check/rules/technical/caa-missing";
import caaOk from "@/lib/site-check/rules/technical/caa-ok";

const rules = [caaMissing, caaOk];

const ok = (...records: string[]): DnsAnswer => {
    return { records, status: "ok" };
};
const FAILED: DnsAnswer = { reason: "timeout", status: "failed" };

const START = goodHtml("", "<h1>Start</h1>");

const check = (domainRecords: DomainRecords | undefined) =>
    runRules(rules, scan([pageAt("/", START)], { domainRecords })).map((finding) => [finding.ruleId, finding.state, finding.severity]);

describe("cAA rules", () => {
    it("reports a domain with no CAA record on the way as low", () => {
        expect(check({ caa: ok(), domain: "example.test" })).toStrictEqual([["technical-caa-missing", "found", "low"]]);
    });

    it("names the domain in the finding", () => {
        expect(runRules([caaMissing], scan([pageAt("/", START)], { domainRecords: { caa: ok(), domain: "example.test" } }))).toMatchObject([
            { values: { domain: "example.test" } },
        ]);
    });

    it("reports ok, with the number of records, when a CAA record is published", () => {
        expect(
            runRules(
                rules,
                scan([pageAt("/", START)], { domainRecords: { caa: ok('0 issue "ca.example"', '0 iodef "mailto:a@example.test"'), domain: "example.test" } }),
            ),
        ).toMatchObject([{ ruleId: "technical-caa-ok", severity: "ok", state: "ok", values: { count: 2, domain: "example.test" } }]);
    });

    it("reports a record set with only iodef as missing, and a set with issue, issuewild or an unreadable tag as present (RFC 8659 section 3)", () => {
        expect(check({ caa: ok('0 iodef "mailto:a@example.test"'), domain: "example.test" })).toStrictEqual([["technical-caa-missing", "found", "low"]]);
        expect(check({ caa: ok('0 iodef "mailto:a@example.test"', '0 issue ";"'), domain: "example.test" })).toStrictEqual([["technical-caa-ok", "ok", "ok"]]);
        expect(check({ caa: ok('128 issuewild "ca.example"'), domain: "example.test" })).toStrictEqual([["technical-caa-ok", "ok", "ok"]]);
        expect(check({ caa: ok("\\# 22 000569737375656c657473656e63727970742e6f7267"), domain: "example.test" })).toStrictEqual([
            ["technical-caa-ok", "ok", "ok"],
        ]);
        expect(check({ caa: ok("\\# 7 0005696f646566"), domain: "example.test" })).toStrictEqual([["technical-caa-missing", "found", "low"]]);
        expect(check({ caa: ok("unreadable"), domain: "example.test" })).toStrictEqual([["technical-caa-ok", "ok", "ok"]]);
    });

    it("says not tested, once, when the lookup gave no answer, and never calls it missing", () => {
        expect(check({ caa: FAILED, domain: "example.test" })).toStrictEqual([["technical-caa-missing", "not-tested", "low"]]);
    });

    it("says nothing when the lookup was not made or the client could not ask for CAA", () => {
        expect(check(undefined)).toStrictEqual([]);
        expect(check({ domain: "example.test" })).toStrictEqual([]);
    });

    it("passes the catalog checks of both rules", () => {
        expect(catalogProblems(caaMissing, [{ domain: "example.test" }])).toStrictEqual([]);
        expect(catalogProblems(caaOk, [{ count: 2, domain: "example.test" }])).toStrictEqual([]);
    });
});
