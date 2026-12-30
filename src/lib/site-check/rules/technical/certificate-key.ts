import type { CertificateKey } from "@/lib/site-check/http-types";
import type { Basis } from "@/lib/site-check/types";

/**
 * What the certificate algorithm rules share. The key and signature algorithms are read from the certificates the start page's own handshake brought (`fetch.server.ts`): the leaf and the
 * intermediates, not the root. Weak today means what the CA/Browser Forum's Baseline Requirements (version 2.3.2, read 2026-12-21) no longer allow a certificate authority to issue:
 * an RSA key under 2048 bits (section 6.1.5) and a SHA-1 signature (all remaining use sunset on 2026-09-15, section 1.2.2), plus MD5 and DSA, which no list allows. The same section 6.1.5 allows only RSA
 * and ECDSA keys, which is why a certificate with a post-quantum signature (ML-DSA, FIPS 204) cannot be had for a public website yet.
 */

const CERTIFICATE_BASIS: Basis[] = [
    {
        kind: "guidance",
        readOn: "2026-12-21",
        reference: "CA/Browser Forum, Baseline Requirements for TLS Server Certificates, version 2.3.2 (3 December 2026), sections 1.2.2 and 6.1.5",
        referenceDe: "CA/Browser Forum, Baseline Requirements für TLS-Serverzertifikate, Version 2.3.2 (3. Dezember 2026), Abschnitte 1.2.2 und 6.1.5",
        url: "https://cabforum.org/working-groups/server/baseline-requirements/requirements/",
    },
    {
        kind: "guidance",
        readOn: "2026-12-21",
        reference: "NIST FIPS 204 (ML-DSA) and FIPS 205 (SLH-DSA), 13 August 2024",
        referenceDe: "NIST FIPS 204 (ML-DSA) und FIPS 205 (SLH-DSA), 13. August 2024",
        url: "https://csrc.nist.gov/pubs/fips/204/final",
    },
];

const MIN_RSA_BITS = 2048;
const WEAK_SIGNATURE = /md[245]|sha-?1(?!\d)/i;
const CURVE_NAMES: Readonly<Record<string, string>> = { prime256v1: "P-256", secp256r1: "P-256", secp384r1: "P-384", secp521r1: "P-521" };
/** RSA keys, in the two forms a certificate carries them: the plain one and the one restricted to RSASSA-PSS. The size rule is the same. */
const isRsa = (key: CertificateKey): boolean => key.type === "rsa" || key.type === "rsa-pss";

/** The key in short form for a message: `RSA 2048 Bit`, `ECDSA P-256`, `Ed25519`. */
const describeKey = (key: CertificateKey): string => {
    if (isRsa(key)) {
        const name = key.type === "rsa" ? "RSA" : "RSA-PSS";

        return key.bits === undefined ? name : `${name} ${String(key.bits)} Bit`;
    }

    if (key.type === "ec") {
        return `ECDSA ${CURVE_NAMES[key.curve ?? ""] ?? key.curve ?? ""}`.trim();
    }

    return key.type === "ed25519" ? "Ed25519" : key.type === "ed448" ? "Ed448" : key.type.toUpperCase();
};

/**
 * The parts of a certificate that are no longer allowed, as short labels: an RSA key under 2048 bits, a DSA key, or an MD2, MD4, MD5 or SHA-1 signature. A signature the bytes did not
 * show (`signature` missing) is not judged here, and neither is a key whose size is unknown.
 */
const weakParts = (key: CertificateKey): string[] => [
    ...((isRsa(key) && key.bits !== undefined && key.bits < MIN_RSA_BITS) || key.type === "dsa" ? [describeKey(key)] : []),
    ...(key.signature !== undefined && WEAK_SIGNATURE.test(key.signature) ? [key.signature] : []),
];

export { CERTIFICATE_BASIS, describeKey, weakParts };
