import { describe, expect, it } from "vitest";

import type { DnsAnswer, DomainRecords, MailRecords } from "@/lib/site-check/http-types";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { goodHtml, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import mtaStsMissing from "@/lib/site-check/rules/technical/mta-sts-missing";
import mtaStsOk from "@/lib/site-check/rules/technical/mta-sts-ok";
import tlsRptMissing from "@/lib/site-check/rules/technical/tls-rpt-missing";

const rules = [mtaStsMissing, mtaStsOk, tlsRptMissing];

const ok = (...records: string[]): DnsAnswer => {
    return { records, status: "ok" };
};
const FAILED: DnsAnswer = { reason: "timeout", status: "failed" };
const STS = ok("v=STSv1; id=20261221000000");
const RPT = ok("v=TLSRPTv1; rua=mailto:t@example.test");

const mail = (mx: DnsAnswer = ok("mail.example.test"), domain = "example.test"): MailRecords => {
    return { dmarc: ok(), domain, mx, spf: ok() };
};
const records = (overrides: Partial<DomainRecords> = {}): DomainRecords => {
    return { domain: "example.test", mtaSts: ok(), tlsRpt: ok(), ...overrides };
};

const START = goodHtml("", "<h1>Start</h1>");
const START_WITH_IMPRINT = goodHtml("", '<h1>Start</h1><a href="/impressum">Impressum</a>');
const imprint = (email: string) => pageAt("/impressum", goodHtml("", `<h1>Impressum</h1><p>Kontakt: ${email}</p>`));

const check = (domainRecords: DomainRecords | undefined, mailRecords: MailRecords | null = mail()) =>
    runRules(rules, scan([pageAt("/", START)], { domainRecords, mailRecords: mailRecords ?? undefined })).map((finding) => [
        finding.ruleId,
        finding.state,
        finding.severity,
    ]);

describe("mTA-STS and TLS-RPT rules", () => {
    it("reports a domain with mail exchangers and no MTA-STS record as low, and names the domain", () => {
        expect(check(records())).toStrictEqual([["technical-mta-sts-missing", "found", "low"]]);
        expect(runRules([mtaStsMissing], scan([pageAt("/", START)], { domainRecords: records(), mailRecords: mail() }))).toMatchObject([
            { values: { domain: "example.test" } },
        ]);
    });

    it("reports ok for exactly one record that starts with v=STSv1 and has an id, and then asks for TLS-RPT", () => {
        expect(check(records({ mtaSts: STS, tlsRpt: RPT }))).toStrictEqual([["technical-mta-sts-ok", "ok", "ok"]]);
        expect(check(records({ mtaSts: STS }))).toStrictEqual([
            ["technical-mta-sts-ok", "ok", "ok"],
            ["technical-tls-rpt-missing", "found", "low"],
        ]);
    });

    it("does not ask for TLS-RPT when there is no MTA-STS record, or when that record cannot be judged", () => {
        expect(check(records({ tlsRpt: ok() }))).toStrictEqual([["technical-mta-sts-missing", "found", "low"]]);
        expect(check(records({ mtaSts: ok("v=STSv1; id=1", "v=STSv1; id=2"), tlsRpt: ok() }))).toStrictEqual([]);
        expect(check(records({ mtaSts: ok("v=STSv1;"), tlsRpt: ok() }))).toStrictEqual([]);
    });

    it("discards records that do not begin with v=STSv1; as RFC 8461 section 3.1 says", () => {
        expect(check(records({ mtaSts: ok("google-site-verification=abc") }))).toStrictEqual([["technical-mta-sts-missing", "found", "low"]]);
        expect(check(records({ mtaSts: ok("google-site-verification=abc", "v=STSv1; id=abc123"), tlsRpt: RPT }))).toStrictEqual([
            ["technical-mta-sts-ok", "ok", "ok"],
        ]);
    });

    it("reads a TLS-RPT record by its version tag only", () => {
        expect(check(records({ mtaSts: STS, tlsRpt: ok("v=DMARC1; p=none") }))).toStrictEqual([
            ["technical-mta-sts-ok", "ok", "ok"],
            ["technical-tls-rpt-missing", "found", "low"],
        ]);
    });

    it("says nothing for a domain without mail exchangers, with a null MX, or whose MX lookup failed", () => {
        expect(check(records(), mail(ok()))).toStrictEqual([]);
        expect(check(records(), mail(ok(".")))).toStrictEqual([]);
        expect(check(records(), mail(FAILED))).toStrictEqual([]);
        expect(check(records(), null)).toStrictEqual([]);
    });

    it("says not tested, once, when the MX lookup failed and the imprint names an address on the domain, where no SPF row says the gap", () => {
        const pages = [pageAt("/", START_WITH_IMPRINT), imprint("kontakt@example.test")];
        const found = runRules(rules, scan(pages, { domainRecords: records({ mtaSts: STS, tlsRpt: RPT }), mailRecords: mail(FAILED) }));

        expect(found.map((finding) => [finding.ruleId, finding.state])).toStrictEqual([["technical-mta-sts-missing", "not-tested"]]);
        expect(found).toMatchObject([{ values: { reason: "lookup-failed" } }]);
    });

    it("leaves the failed MX lookup to the SPF rule when the imprint does not settle whether the domain has mail, and when it names another domain", () => {
        expect(
            runRules(rules, scan([pageAt("/", START_WITH_IMPRINT), imprint("kontakt@gmail.example")], { domainRecords: records(), mailRecords: mail(FAILED) })),
        ).toStrictEqual([]);
    });

    it("says nothing when the mail records and the domain records are about different domains", () => {
        expect(check(records(), mail(ok("mail.example.test"), "other.test"))).toStrictEqual([]);
    });

    it("says not tested, never missing, when the lookup of the record gave no answer", () => {
        expect(check(records({ mtaSts: FAILED }))).toStrictEqual([["technical-mta-sts-missing", "not-tested", "low"]]);
        expect(check(records({ mtaSts: STS, tlsRpt: FAILED }))).toStrictEqual([
            ["technical-mta-sts-ok", "ok", "ok"],
            ["technical-tls-rpt-missing", "not-tested", "low"],
        ]);
    });

    it("says nothing when the lookup was not made", () => {
        expect(check(undefined)).toStrictEqual([]);
        expect(check({ domain: "example.test" })).toStrictEqual([]);
    });

    it("passes the catalog checks of the rules", () => {
        expect(catalogProblems(mtaStsMissing, [{ domain: "example.test" }])).toStrictEqual([]);
        expect(catalogProblems(mtaStsOk, [{ domain: "example.test" }])).toStrictEqual([]);
        expect(catalogProblems(tlsRptMissing, [{ domain: "example.test" }])).toStrictEqual([]);
    });
});
