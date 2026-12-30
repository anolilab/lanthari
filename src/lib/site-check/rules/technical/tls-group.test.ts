import { describe, expect, it } from "vitest";

import type { TlsFacts } from "@/lib/site-check/http-types";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { goodHtml, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import pqKeyExchangeMissing from "@/lib/site-check/rules/technical/pq-key-exchange-missing";
import pqKeyExchangeOk from "@/lib/site-check/rules/technical/pq-key-exchange-ok";
import tls13NotOffered from "@/lib/site-check/rules/technical/tls13-not-offered";
import tlsModern from "@/lib/site-check/rules/technical/tls-modern";

const rules = [tlsModern, tls13NotOffered, pqKeyExchangeMissing, pqKeyExchangeOk];

const check = (tls: string | undefined, tlsFacts: TlsFacts | undefined) =>
    runRules(rules, scan([pageAt("/", goodHtml(), { tls, tlsFacts })])).map((finding) => [finding.ruleId, finding.state, finding.severity]);

describe("tLS 1.3 and the hybrid key exchange", () => {
    it("reports a start page served over TLS 1.2 as low, and only that rule: the hybrid group needs TLS 1.3", () => {
        expect(check("TLSv1.2", { group: "prime256v1", hybridOffered: true })).toStrictEqual([["technical-tls13-not-offered", "found", "low"]]);
    });

    it("names the version and the address in the TLS 1.3 finding", () => {
        expect(runRules([tls13NotOffered], scan([pageAt("/", goodHtml(), { tls: "TLSv1.2" })]))).toMatchObject([
            { values: { tls: "TLS 1.2", url: expect.stringContaining("/") as string } },
        ]);
    });

    it("reports ok for TLS 1.3 with a hybrid group", () => {
        expect(check("TLSv1.3", { group: "X25519MLKEM768", hybridOffered: true })).toStrictEqual([
            ["technical-tls-modern", "ok", "ok"],
            ["technical-pq-key-exchange-ok", "ok", "ok"],
        ]);
    });

    it("recognises exactly the three hybrid groups of RFC 10024, and not pure ML-KEM or the earlier Kyber draft", () => {
        for (const group of ["X25519MLKEM768", "SecP256r1MLKEM768", "SecP384r1MLKEM1024"]) {
            expect(check("TLSv1.3", { group, hybridOffered: true })).toContainEqual(["technical-pq-key-exchange-ok", "ok", "ok"]);
        }

        for (const group of ["MLKEM768", "MLKEM1024", "X25519Kyber768Draft00", "X25519MLKEM768Draft"]) {
            expect(check("TLSv1.3", { group, hybridOffered: true }), group).toContainEqual(["technical-pq-key-exchange-missing", "found", "low"]);
        }
    });

    it("reports a classical group under TLS 1.3 as low, with the group named", () => {
        expect(check("TLSv1.3", { group: "X25519", hybridOffered: true })).toStrictEqual([
            ["technical-tls-modern", "ok", "ok"],
            ["technical-pq-key-exchange-missing", "found", "low"],
        ]);
        expect(
            runRules([pqKeyExchangeMissing], scan([pageAt("/", goodHtml(), { tls: "TLSv1.3", tlsFacts: { group: "prime256v1", hybridOffered: true } })])),
        ).toMatchObject([{ values: { group: "prime256v1" } }]);
    });

    it('says a "not applicable" row, never a "not tested" one, when the handshake showed no group (a finite-field group has no name) or the checker did not offer the hybrid group', () => {
        expect(check("TLSv1.3", { hybridOffered: true })).toStrictEqual([
            ["technical-tls-modern", "ok", "ok"],
            ["technical-pq-key-exchange-missing", "not-applicable", "low"],
        ]);
        expect(check("TLSv1.3", { group: "X25519", hybridOffered: false })).toStrictEqual([
            ["technical-tls-modern", "ok", "ok"],
            ["technical-pq-key-exchange-missing", "not-applicable", "low"],
        ]);
        expect(runRules([pqKeyExchangeMissing], scan([pageAt("/", goodHtml(), { tls: "TLSv1.3", tlsFacts: { hybridOffered: true } })]))).toMatchObject([
            { values: { reason: "group-unknown" } },
        ]);
        expect(
            runRules([pqKeyExchangeMissing], scan([pageAt("/", goodHtml(), { tls: "TLSv1.3", tlsFacts: { group: "X25519MLKEM768", hybridOffered: false } })])),
        ).toMatchObject([{ values: { reason: "hybrid-not-offered" } }]);
    });

    it("says nothing about the key exchange for a page without TLS or a transport that gave no facts", () => {
        expect(check(undefined, undefined)).toStrictEqual([]);
        expect(check("TLSv1.3", undefined)).toStrictEqual([["technical-tls-modern", "ok", "ok"]]);
    });

    it("says nothing about the key exchange when the start page was not read", () => {
        const withoutStart = scan([pageAt("/", goodHtml(), { tls: "TLSv1.3", tlsFacts: { group: "X25519", hybridOffered: true } })], {
            incomplete: [{ reason: "timeout", role: "start", url: "https://example.test/" }],
        });

        expect(runRules([tls13NotOffered, pqKeyExchangeMissing, pqKeyExchangeOk], withoutStart)).toStrictEqual([]);
    });

    it("passes the catalog checks of the rules", () => {
        expect(catalogProblems(tls13NotOffered, [{ tls: "TLS 1.2", url: "https://example.test/" }])).toStrictEqual([]);
        expect(catalogProblems(pqKeyExchangeMissing, [{ group: "X25519", url: "https://example.test/" }])).toStrictEqual([]);
        expect(catalogProblems(pqKeyExchangeOk, [{ group: "X25519MLKEM768", url: "https://example.test/" }])).toStrictEqual([]);
    });
});
