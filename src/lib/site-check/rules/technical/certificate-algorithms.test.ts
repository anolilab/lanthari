import { describe, expect, it } from "vitest";

import type { CertificateInfo, CertificateKey } from "@/lib/site-check/http-types";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { goodHtml, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import certificateAlgorithmWeak from "@/lib/site-check/rules/technical/certificate-algorithm-weak";
import certificateAlgorithms from "@/lib/site-check/rules/technical/certificate-algorithms";

const rules = [certificateAlgorithmWeak, certificateAlgorithms];

const EC: CertificateKey = { curve: "prime256v1", signature: "ecdsa-with-SHA256", type: "ec" };
const RSA_2048: CertificateKey = { bits: 2048, signature: "sha256WithRSAEncryption", type: "rsa" };

const certificate = (...chain: CertificateKey[]): CertificateInfo => {
    return { chain, issuer: "Test CA", validFrom: "2026-12-01T00:00:00.000Z", validTo: "2027-03-01T00:00:00.000Z" };
};

const check = (cert: CertificateInfo | undefined) => runRules(rules, scan([pageAt("/", goodHtml(), { certificate: cert, tls: "TLSv1.3" })]));
const summary = (cert: CertificateInfo | undefined) => check(cert).map((finding) => [finding.ruleId, finding.state, finding.severity]);

describe("certificate algorithm rules", () => {
    it("reports an RSA key under 2048 bits as low, and names the key", () => {
        const findings = check(certificate({ bits: 1024, signature: "sha256WithRSAEncryption", type: "rsa" }));

        expect(findings).toMatchObject([{ ruleId: "technical-certificate-algorithm-weak", severity: "low", state: "found", values: { weak: "RSA 1024 Bit" } }]);
    });

    it("names only what is weak: the signature for a SHA-1 certificate, both for a short key with MD5", () => {
        expect(check(certificate({ bits: 2048, signature: "sha1WithRSAEncryption", type: "rsa" }))).toMatchObject([
            { values: { weak: "sha1WithRSAEncryption" } },
        ]);
        expect(check(certificate({ bits: 1024, signature: "md5WithRSAEncryption", type: "rsa" }))).toMatchObject([
            { values: { weak: "RSA 1024 Bit, md5WithRSAEncryption" } },
        ]);
        expect(check(certificate({ signature: "dsa_with_SHA256", type: "dsa" }))).toMatchObject([{ values: { weak: "DSA" } }]);
    });

    it("judges an RSA-PSS key by its size and an RSASSA-PSS signature by its hash", () => {
        expect(check(certificate({ bits: 1024, signature: "rsassa-pss-sha256", type: "rsa-pss" }))).toMatchObject([{ values: { weak: "RSA-PSS 1024 Bit" } }]);
        expect(check(certificate({ bits: 2048, signature: "rsassa-pss-sha1", type: "rsa-pss" }))).toMatchObject([{ values: { weak: "rsassa-pss-sha1" } }]);
        expect(summary(certificate({ bits: 3072, signature: "rsassa-pss-sha256", type: "rsa-pss" }))).toStrictEqual([
            ["technical-certificate-algorithms", "ok", "ok"],
        ]);
    });

    it("says not tested, and gives no information, when a signature could not be read, and still reports what is weak by the key", () => {
        expect(summary(certificate({ bits: 2048, type: "rsa" }))).toStrictEqual([["technical-certificate-algorithm-weak", "not-tested", "low"]]);
        expect(summary(certificate(EC, { bits: 2048, type: "rsa" }))).toStrictEqual([["technical-certificate-algorithm-weak", "not-tested", "low"]]);
        expect(summary(certificate({ bits: 1024, type: "rsa" }))).toStrictEqual([["technical-certificate-algorithm-weak", "found", "low"]]);
    });

    it("never prints an empty value: the unknown signature of an unreadable certificate is not in any text", () => {
        for (const finding of check(certificate({ bits: 1024, type: "rsa" }))) {
            expect(Object.values(finding.values).every((value) => String(value) !== "")).toBe(true);
        }
    });

    it("reports a SHA-1 or MD5 signature, in the leaf or in an intermediate, and a DSA key", () => {
        for (const weak of [
            { bits: 2048, signature: "sha1WithRSAEncryption", type: "rsa" },
            { curve: "prime256v1", signature: "ecdsa-with-SHA1", type: "ec" },
            { bits: 2048, signature: "md5WithRSAEncryption", type: "rsa" },
            { signature: "dsa_with_SHA256", type: "dsa" },
        ]) {
            expect(summary(certificate(EC, weak))).toStrictEqual([["technical-certificate-algorithm-weak", "found", "low"]]);
        }
    });

    it("does not report RSA 2048 or 4096, ECDSA, Ed25519, or SHA-256, SHA-384 and SHA-512 signatures", () => {
        for (const good of [
            RSA_2048,
            { ...RSA_2048, bits: 4096 },
            EC,
            { signature: "ED25519", type: "ed25519" },
            { bits: 3072, signature: "sha512WithRSAEncryption", type: "rsa" },
            { curve: "secp384r1", signature: "ecdsa-with-SHA384", type: "ec" },
        ]) {
            expect(summary(certificate(good))).toStrictEqual([["technical-certificate-algorithms", "ok", "ok"]]);
        }
    });

    it("gives the information with the key, signature and end date, and nothing else, for a good certificate", () => {
        expect(check(certificate(RSA_2048, EC))).toMatchObject([
            {
                ruleId: "technical-certificate-algorithms",
                severity: "ok",
                state: "ok",
                values: { date: "2027-03-01", key: "RSA 2048 Bit", signature: "sha256WithRSAEncryption" },
            },
        ]);
        expect(check(certificate(EC))).toMatchObject([{ values: { key: "ECDSA P-256" } }]);
    });

    it("gives no information next to a finding", () => {
        expect(summary(certificate(RSA_2048, { bits: 1024, signature: "sha256WithRSAEncryption", type: "rsa" }))).toStrictEqual([
            ["technical-certificate-algorithm-weak", "found", "low"],
        ]);
    });

    it("says not tested when the chain could not be read at all", () => {
        expect(summary({ issuer: "Test CA", validFrom: "2026-12-01T00:00:00.000Z", validTo: "2027-03-01T00:00:00.000Z" })).toStrictEqual([
            ["technical-certificate-algorithm-weak", "not-tested", "low"],
        ]);
    });

    it("says nothing when the certificate could not be read, and for a page without TLS", () => {
        expect(summary(undefined)).toStrictEqual([]);
        expect(runRules(rules, scan([pageAt("/", goodHtml())]))).toStrictEqual([]);
    });

    it("never calls the missing post-quantum signature a finding: the information rule has the severity ok", () => {
        expect(certificateAlgorithms.severity).toBe("ok");
        expect(certificateAlgorithms.messages.de.observation).toContain("noch nicht verfügbar");
        expect(certificateAlgorithms.messages.en.observation).toContain("not yet available");
    });

    it("passes the catalog checks of both rules", () => {
        expect(catalogProblems(certificateAlgorithmWeak, [{ url: "https://example.test/", weak: "RSA 1024 Bit, sha1WithRSAEncryption" }])).toStrictEqual([]);
        expect(
            catalogProblems(certificateAlgorithms, [
                { date: "2027-03-01", key: "RSA 2048 Bit", signature: "sha256WithRSAEncryption", url: "https://example.test/" },
            ]),
        ).toStrictEqual([]);
    });
});
