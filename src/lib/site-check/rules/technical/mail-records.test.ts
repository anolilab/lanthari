import { describe, expect, it } from "vitest";

import type { DnsAnswer, MailRecords } from "@/lib/site-check/http-types";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import dmarcMissing from "@/lib/site-check/rules/technical/dmarc-missing";
import dmarcNone from "@/lib/site-check/rules/technical/dmarc-none";
import mailRecordsOk from "@/lib/site-check/rules/technical/mail-records-ok";
import spfMissing from "@/lib/site-check/rules/technical/spf-missing";
import spfPermissive from "@/lib/site-check/rules/technical/spf-permissive";
import { runRules } from "@/lib/site-check/rules/run-rules";

const rules = [spfMissing, spfPermissive, dmarcMissing, dmarcNone, mailRecordsOk];

const ok = (...records: string[]): DnsAnswer => {
    return { records, status: "ok" };
};
const MX = ok("mail.example.test");
const STRICT = ok("v=spf1 include:_spf.mailprovider.example -all");
const REJECT = ok("v=DMARC1; p=reject; rua=mailto:r@example.test");

const records = (overrides: Partial<MailRecords> = {}): MailRecords => {
    return { dmarc: ok(), domain: "example.test", mx: MX, spf: ok(), ...overrides };
};

const START = goodHtml("", '<h1>Start</h1><a href="/impressum">Impressum</a>');
const imprint = (email: string) => pageAt("/impressum", goodHtml("", `<h1>Impressum</h1><p>Kontakt: ${email}</p>`));

const check = (mail: MailRecords | undefined, pages = [pageAt("/", START)]) =>
    runRules(rules, scan(pages, { mailRecords: mail })).map((finding) => [finding.ruleId, finding.state, finding.severity]);

describe("sPF and DMARC rules", () => {
    it("reports a missing SPF and DMARC record of a domain with mail exchangers", () => {
        expect(check(records())).toStrictEqual([
            ["technical-spf-missing", "found", "medium"],
            ["technical-dmarc-missing", "found", "medium"],
        ]);
    });

    it("reports an SPF record that ends in +all, ?all or a bare all as permissive, and names the ending", () => {
        for (const [text, ending] of [
            ["v=spf1 include:a.example +all", "+all"],
            ["v=spf1 mx ?all", "?all"],
            ["v=spf1 all", "+all"],
        ] as const) {
            const findings = runRules([spfPermissive], scan([pageAt("/", START)], { mailRecords: records({ spf: ok(text) }) }));

            expect(findings).toMatchObject([
                { ruleId: "technical-spf-permissive", severity: "medium", state: "found", values: { domain: "example.test", ending } },
            ]);
        }
    });

    it("reports a DMARC policy of none as low", () => {
        expect(check(records({ dmarc: ok("v=DMARC1; p=none; rua=mailto:r@example.test"), spf: STRICT }))).toStrictEqual([
            ["technical-dmarc-none", "found", "low"],
        ]);
    });

    it("reports ok for a strict SPF record and a DMARC policy of quarantine or reject", () => {
        expect(check(records({ dmarc: REJECT, spf: STRICT }))).toStrictEqual([["technical-mail-records-ok", "ok", "ok"]]);
        expect(check(records({ dmarc: ok("v=DMARC1; p=quarantine"), spf: ok("v=spf1 mx ~all") }))).toStrictEqual([["technical-mail-records-ok", "ok", "ok"]]);
    });

    it("does not judge what it cannot read: two SPF records, a redirect, no all, a DMARC record without a policy", () => {
        expect(check(records({ dmarc: ok("v=DMARC1"), spf: ok("v=spf1 -all", "v=spf1 +all") }))).toStrictEqual([]);
        expect(check(records({ dmarc: REJECT, spf: ok("v=spf1 redirect=_spf.example.test") }))).toStrictEqual([]);
        expect(check(records({ dmarc: REJECT, spf: ok("v=spf1 include:a.example") }))).toStrictEqual([]);
    });

    it("is silent for a domain with no mail: no exchangers, a null MX, and no address in the imprint", () => {
        expect(check(records({ mx: ok() }))).toStrictEqual([]);
        expect(check(records({ mx: ok(".") }))).toStrictEqual([]);
        expect(check(records({ mx: ok() }), [pageAt("/", START), imprint("kontakt@gmail.example")])).toStrictEqual([]);
    });

    it("runs for a domain without exchangers when the imprint names an address on it", () => {
        expect(check(records({ mx: ok() }), [pageAt("/", START), imprint("kontakt@example.test")])).toStrictEqual([
            ["technical-spf-missing", "found", "medium"],
            ["technical-dmarc-missing", "found", "medium"],
        ]);
        expect(check(records({ mx: ok() }), [pageAt("/", START), imprint("kontakt@www.example.test")])).toHaveLength(2);
    });

    it("says not tested, once per record, when a lookup gave no answer", () => {
        const failed: DnsAnswer = { reason: "timeout", status: "failed" };

        expect(check(records({ dmarc: failed, spf: failed }))).toStrictEqual([
            ["technical-spf-missing", "not-tested", "medium"],
            ["technical-dmarc-missing", "not-tested", "medium"],
        ]);
        expect(
            runRules(rules, scan([pageAt("/", START)], { mailRecords: records({ dmarc: failed, spf: failed }) })).map((finding) => finding.values.reason),
        ).toStrictEqual(["lookup-failed", "lookup-failed"]);
    });

    it("says not tested once when the MX lookup failed and the imprint does not settle whether the domain has mail", () => {
        const failed: DnsAnswer = { reason: "error", status: "failed" };

        expect(check(records({ mx: failed }))).toStrictEqual([["technical-spf-missing", "not-tested", "medium"]]);
    });

    it("is silent without a lookup, as in a scan the lookups did not run for", () => {
        expect(check(undefined)).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        const sample = [{ domain: "example.test", ending: "?all", policy: "reject", spf: "-all" }];

        for (const rule of rules) {
            expect(catalogProblems(rule, sample), rule.id).toStrictEqual([]);
        }
    });
});
