import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { signatureAlgorithmOf } from "@/lib/site-check/certificate-signature";

/** The certificates here are built byte by byte, so no test depends on which algorithms the local OpenSSL is willing to make; a few real certificates cross-check the reader. */

const der = (tag: number, ...parts: Buffer[]): Buffer => {
    const content = Buffer.concat(parts);
    const length =
        content.length < 0x80
            ? Buffer.from([content.length])
            : content.length < 0x100
              ? Buffer.from([0x81, content.length])
              : Buffer.from([0x82, content.length >> 8, content.length & 0xff]);

    return Buffer.concat([Buffer.from([tag]), length, content]);
};

const oid = (dotted: string): Buffer => {
    const [first = 0, second = 0, ...rest] = dotted.split(".").map(Number);
    const bytes = [first * 40 + second];

    for (const part of rest) {
        const groups = [part & 0x7f];

        for (let value = part >> 7; value > 0; value >>= 7) {
            groups.unshift((value & 0x7f) | 0x80);
        }

        bytes.push(...groups);
    }

    return der(0x06, Buffer.from(bytes));
};

const NULL = Buffer.from([0x05, 0x00]);

/** A certificate shell: an empty TBS, the algorithm identifier and a signature value. Only the algorithm identifier is read. */
const certificate = (identifier: Buffer): Buffer => der(0x30, der(0x30), identifier, der(0x03, Buffer.from([0, 1, 2, 3])));
const algorithm = (dotted: string, parameters: Buffer[] = []): Buffer => der(0x30, oid(dotted), ...parameters);

describe("signatureAlgorithmOf", () => {
    it.each([
        ["1.2.840.113549.1.1.4", "md5WithRSAEncryption"],
        ["1.2.840.113549.1.1.5", "sha1WithRSAEncryption"],
        ["1.2.840.113549.1.1.11", "sha256WithRSAEncryption"],
        ["1.2.840.113549.1.1.12", "sha384WithRSAEncryption"],
        ["1.2.840.113549.1.1.13", "sha512WithRSAEncryption"],
        ["1.2.840.10045.4.1", "ecdsa-with-SHA1"],
        ["1.2.840.10045.4.3.2", "ecdsa-with-SHA256"],
        ["1.2.840.10045.4.3.3", "ecdsa-with-SHA384"],
        ["1.2.840.10040.4.3", "dsa-with-sha1"],
        ["1.3.101.112", "ED25519"],
    ])("names %s as %s", (dotted, name) => {
        expect(signatureAlgorithmOf(certificate(algorithm(dotted, [NULL])))).toBe(name);
    });

    it("names RSASSA-PSS by the hash in its parameters, and by SHA-1 when it names none (RFC 4055 section 3.1)", () => {
        const hash = (dotted: string): Buffer => der(0x30, der(0xa0, der(0x30, oid(dotted), NULL)));

        expect(signatureAlgorithmOf(certificate(algorithm("1.2.840.113549.1.1.10", [hash("2.16.840.1.101.3.4.2.1")])))).toBe("rsassa-pss-sha256");
        expect(signatureAlgorithmOf(certificate(algorithm("1.2.840.113549.1.1.10", [hash("1.3.14.3.2.26")])))).toBe("rsassa-pss-sha1");
        expect(signatureAlgorithmOf(certificate(algorithm("1.2.840.113549.1.1.10", [der(0x30)])))).toBe("rsassa-pss-sha1");
        expect(signatureAlgorithmOf(certificate(algorithm("1.2.840.113549.1.1.10")))).toBe("rsassa-pss-sha1");
    });

    it("names an algorithm it does not know by its dotted OID, with a multi-byte arc, and never by an empty value", () => {
        expect(signatureAlgorithmOf(certificate(algorithm("2.16.840.1.101.3.4.3.17")))).toBe("2.16.840.1.101.3.4.3.17");
        expect(signatureAlgorithmOf(certificate(algorithm("1.3.6.1.4.1.311.60.2.1.3")))).toBe("1.3.6.1.4.1.311.60.2.1.3");
    });

    it("reads a certificate with a long-form length", () => {
        const long = der(0x30, der(0x30, Buffer.alloc(300)), algorithm("1.2.840.113549.1.1.11", [NULL]), der(0x03, Buffer.alloc(260)));

        expect(signatureAlgorithmOf(long)).toBe("sha256WithRSAEncryption");
    });

    it("gives undefined for bytes that are no certificate: empty, cut short, no identifier, no OID, a wrong tag", () => {
        const whole = certificate(algorithm("1.2.840.113549.1.1.11", [NULL]));

        expect(signatureAlgorithmOf(Buffer.alloc(0))).toBeUndefined();
        expect(signatureAlgorithmOf(Buffer.from("no certificate"))).toBeUndefined();
        expect(signatureAlgorithmOf(whole.subarray(0, 12))).toBeUndefined();
        expect(signatureAlgorithmOf(der(0x30, der(0x30)))).toBeUndefined();
        expect(signatureAlgorithmOf(der(0x30, der(0x30), der(0x30)))).toBeUndefined();
        expect(signatureAlgorithmOf(der(0x31, der(0x30), algorithm("1.3.101.112")))).toBeUndefined();
        expect(signatureAlgorithmOf(Buffer.from([0x30, 0x85, 1, 2, 3, 4, 5]))).toBeUndefined();
    });
});

describe("signatureAlgorithmOf on certificates OpenSSL made", () => {
    const openssl = ((): boolean => {
        try {
            execFileSync("openssl", ["version"], { stdio: "ignore" });

            return true;
        } catch {
            return false;
        }
    })();

    it.skipIf(!openssl)("reads RSA with SHA-256, ECDSA, Ed25519 and RSA-PSS, and agrees with Node where Node reports the algorithm", () => {
        const dir = mkdtempSync(join(tmpdir(), "lanthari-sig-"));

        try {
            const made = (name: string, keyArguments: string[]): Buffer => {
                execFileSync(
                    "openssl",
                    [
                        "req",
                        "-x509",
                        "-newkey",
                        ...keyArguments,
                        "-nodes",
                        "-keyout",
                        join(dir, `${name}.key`),
                        "-out",
                        join(dir, `${name}.pem`),
                        "-days",
                        "2",
                        "-subj",
                        "/CN=localhost",
                    ],
                    { stdio: "ignore" },
                );

                return new X509Certificate(readFileSync(join(dir, `${name}.pem`), "utf8")).raw;
            };
            const cases: Array<[string, string[], string]> = [
                ["rsa", ["rsa:2048", "-sha256"], "sha256WithRSAEncryption"],
                ["ec", ["ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-sha256"], "ecdsa-with-SHA256"],
                ["ed", ["ed25519"], "ED25519"],
                ["pss", ["rsa:2048", "-sha256", "-sigopt", "rsa_padding_mode:pss"], "rsassa-pss-sha256"],
            ];

            for (const [name, keyArguments, expected] of cases) {
                const raw = made(name, keyArguments);

                expect(signatureAlgorithmOf(raw), name).toBe(expected);

                const fromNode = new X509Certificate(raw).signatureAlgorithm;

                if (typeof fromNode === "string" && fromNode !== "" && name !== "pss") {
                    expect(signatureAlgorithmOf(raw), name).toBe(fromNode);
                }
            }
        } finally {
            rmSync(dir, { force: true, recursive: true });
        }
    });
});
