import { describe, expect, it } from "vitest";

import type { DnsAnswer, HttpScan, MailRecords } from "@/lib/site-check/http-types";
import { areaContext } from "@/lib/site-check/legal-area";
import { toJsonReport } from "@/lib/site-check/report/json";
import { buildReport } from "@/lib/site-check/report/model";
import { effectiveArea } from "@/lib/site-check/rules/area-decisions";
import { goodHtml, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import { runRules } from "@/lib/site-check/rules/run-rules";
import caaMissing from "@/lib/site-check/rules/technical/caa-missing";
import certificateAlgorithmWeak from "@/lib/site-check/rules/technical/certificate-algorithm-weak";
import dnssecAlgorithmLegacy from "@/lib/site-check/rules/technical/dnssec-algorithm-legacy";
import dnssecMissing from "@/lib/site-check/rules/technical/dnssec-missing";
import mtaStsMissing from "@/lib/site-check/rules/technical/mta-sts-missing";
import pqKeyExchangeMissing from "@/lib/site-check/rules/technical/pq-key-exchange-missing";
import tls13NotOffered from "@/lib/site-check/rules/technical/tls13-not-offered";
import tlsRptMissing from "@/lib/site-check/rules/technical/tls-rpt-missing";
import type { RuleDefinition } from "@/lib/site-check/types";
import { LOCALES } from "@/lib/site-check/types";

/**
 * The DNS and TLS rules are technical observations that rest on RFCs, registries and the Baseline Requirements and name no statute: each runs in Germany, Austria and Switzerland alike
 * (with the Swiss rules on or off), and no report shows a statute as its source.
 */

const ok = (...records: string[]): DnsAnswer => {
    return { records, status: "ok" };
};
const mail: MailRecords = { dmarc: ok(), domain: "example.test", mx: ok("mail.example.test"), spf: ok() };

const page = (extra: Partial<HttpScan["pages"][number]>) => pageAt("/", goodHtml(), { tls: "TLSv1.3", ...extra });

const CASES: ReadonlyArray<[RuleDefinition<HttpScan>, HttpScan]> = [
    [caaMissing, scan([page({})], { domainRecords: { caa: ok(), domain: "example.test" } })],
    [mtaStsMissing, scan([page({})], { domainRecords: { domain: "example.test", mtaSts: ok() }, mailRecords: mail })],
    [tlsRptMissing, scan([page({})], { domainRecords: { domain: "example.test", mtaSts: ok("v=STSv1; id=1"), tlsRpt: ok() }, mailRecords: mail })],
    [dnssecMissing, scan([page({})], { domainRecords: { dnssec: { algorithms: [], digestTypes: [], signed: false, status: "ok" }, domain: "example.test" } })],
    [
        dnssecAlgorithmLegacy,
        scan([page({})], { domainRecords: { dnssec: { algorithms: [5], digestTypes: [2], signed: true, status: "ok" }, domain: "example.test" } }),
    ],
    [tls13NotOffered, scan([page({ tls: "TLSv1.2" })])],
    [pqKeyExchangeMissing, scan([page({ tlsFacts: { group: "X25519", hybridOffered: true } })])],
    [
        certificateAlgorithmWeak,
        scan([
            page({
                certificate: {
                    chain: [{ bits: 1024, signature: "sha256WithRSAEncryption", type: "rsa" }],
                    issuer: "Test CA",
                    validFrom: "2026-12-01T00:00:00.000Z",
                    validTo: "2027-03-01T00:00:00.000Z",
                },
            }),
        ]),
    ],
];

describe("the DNS and TLS rules by country", () => {
    it.each(CASES.map(([rule, input]) => [rule.id, rule, input] as const))(
        "%s reports in Germany, Austria and Switzerland, with the Swiss rules on or off",
        (_id, rule, input) => {
            for (const context of [
                areaContext({ area: "de" }),
                areaContext({ area: "at" }),
                areaContext({ area: "at", areaRules: ["at"] }),
                areaContext({ area: "ch" }),
                areaContext({ area: "ch", areaRules: ["ch"] }),
            ]) {
                expect(
                    runRules([rule], input, context).map((result) => result.state),
                    rule.id,
                ).toStrictEqual(["found"]);
            }
        },
    );

    it.each(LOCALES)("shows no statute as the source of any of them (%s)", (locale) => {
        for (const [rule, input] of CASES) {
            for (const context of [areaContext({ area: "de" }), areaContext({ area: "at" }), areaContext({ area: "ch", areaRules: ["ch"] })]) {
                const results = runRules([rule], input, context);
                const report = toJsonReport(
                    buildReport(results, {
                        area: effectiveArea(context),
                        locale,
                        pagesChecked: 1,
                        rules: [rule],
                        scannedOn: "2026-12-21",
                        site: "example.test",
                    }),
                );

                expect(
                    report.findings.map((finding) => finding.ruleId),
                    rule.id,
                ).toStrictEqual([rule.id]);
                expect(rule.needsLegalReview).toBe(false);
                expect(rule.basis.every((entry) => entry.kind !== "statute")).toBe(true);
                expect(report.sources.length).toBeGreaterThan(0);
            }
        }
    });
});
