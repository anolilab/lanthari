/**
 * The signature algorithm of a certificate, read from its DER bytes. Node's `X509Certificate.signatureAlgorithm` exists only from Node 24.9 and the engine supports Node 22.18 and
 * later (`engines`), so the check reads the algorithm identifier itself: `Certificate ::= SEQUENCE { tbsCertificate, signatureAlgorithm, signatureValue }` (RFC 5280 section 4.1).
 * A name is the one OpenSSL gives; an algorithm this table does not know is named by its dotted OID, so a value is never empty. A certificate that cannot be read gives `undefined`.
 */

const SEQUENCE = 0x30;
const OBJECT_IDENTIFIER = 0x06;
const EXPLICIT_0 = 0xa0;

const NAMES: Readonly<Record<string, string>> = {
    "1.2.840.10040.4.3": "dsa-with-sha1",
    "1.2.840.10045.4.1": "ecdsa-with-SHA1",
    "1.2.840.10045.4.3.1": "ecdsa-with-SHA224",
    "1.2.840.10045.4.3.2": "ecdsa-with-SHA256",
    "1.2.840.10045.4.3.3": "ecdsa-with-SHA384",
    "1.2.840.10045.4.3.4": "ecdsa-with-SHA512",
    "1.2.840.113549.1.1.2": "md2WithRSAEncryption",
    "1.2.840.113549.1.1.4": "md5WithRSAEncryption",
    "1.2.840.113549.1.1.5": "sha1WithRSAEncryption",
    "1.2.840.113549.1.1.11": "sha256WithRSAEncryption",
    "1.2.840.113549.1.1.12": "sha384WithRSAEncryption",
    "1.2.840.113549.1.1.13": "sha512WithRSAEncryption",
    "1.2.840.113549.1.1.14": "sha224WithRSAEncryption",
    "1.3.101.112": "ED25519",
    "1.3.101.113": "ED448",
    "2.16.840.1.101.3.4.3.2": "dsa_with_SHA256",
};
const PSS = "1.2.840.113549.1.1.10";
/** The hash of an RSASSA-PSS signature, by the OID of its `hashAlgorithm` parameter. */
const PSS_HASHES: Readonly<Record<string, string>> = {
    "1.3.14.3.2.26": "sha1",
    "2.16.840.1.101.3.4.2.1": "sha256",
    "2.16.840.1.101.3.4.2.2": "sha384",
    "2.16.840.1.101.3.4.2.3": "sha512",
    "2.16.840.1.101.3.4.2.4": "sha224",
};

interface Element {
    content: Buffer;
    end: number;
    tag: number;
}

/** The element that starts at `offset`: its tag, its content and the offset after it. Undefined when the bytes end early or the length form is not DER. */
const elementAt = (bytes: Buffer, offset: number): Element | undefined => {
    const tag = bytes[offset];
    const first = bytes[offset + 1];

    if (tag === undefined || first === undefined) {
        return undefined;
    }

    let length = first;
    let start = offset + 2;

    if (first >= 0x80) {
        const count = first - 0x80;

        if (count === 0 || count > 4) {
            return undefined;
        }

        length = 0;

        for (let index = 0; index < count; index += 1) {
            length = length * 256 + (bytes[start + index] ?? Number.NaN);
        }

        start += count;
    }

    const end = start + length;

    return Number.isNaN(end) || end > bytes.length ? undefined : { content: bytes.subarray(start, end), end, tag };
};

/** The dotted form of an OBJECT IDENTIFIER's content bytes (X.690 section 8.19). */
const dottedOid = (content: Buffer): string => {
    const parts: number[] = [];
    let value = 0;

    for (const byte of content) {
        value = value * 128 + (byte & 0x7f);

        if (byte < 0x80) {
            parts.push(value);
            value = 0;
        }
    }

    const [first = 0] = parts;
    const lead = first < 80 ? [Math.floor(first / 40), first % 40] : [2, first - 80];

    return [...lead, ...parts.slice(1)].join(".");
};

/** The hash named in the parameters of an RSASSA-PSS algorithm identifier; with none given, RFC 4055 section 3.1 makes it SHA-1. */
const pssHash = (parameters: Buffer): string => {
    const hashAlgorithm = elementAt(parameters, 0)?.tag === EXPLICIT_0 ? elementAt(parameters, 0) : undefined;
    const identifier = hashAlgorithm === undefined ? undefined : elementAt(hashAlgorithm.content, 0);
    const oid = identifier === undefined ? undefined : elementAt(identifier.content, 0);

    return oid?.tag === OBJECT_IDENTIFIER ? (PSS_HASHES[dottedOid(oid.content)] ?? dottedOid(oid.content)) : "sha1";
};

/** The signature algorithm of the certificate in DER form, or undefined when its bytes cannot be read as one. */
const signatureAlgorithmOf = (der: Buffer): string | undefined => {
    const certificate = elementAt(der, 0);

    if (certificate?.tag !== SEQUENCE) {
        return undefined;
    }

    const tbs = elementAt(certificate.content, 0);
    const identifier = tbs === undefined ? undefined : elementAt(certificate.content, tbs.end);

    if (tbs?.tag !== SEQUENCE || identifier?.tag !== SEQUENCE) {
        return undefined;
    }

    const oid = elementAt(identifier.content, 0);

    if (oid?.tag !== OBJECT_IDENTIFIER) {
        return undefined;
    }

    const dotted = dottedOid(oid.content);

    if (dotted === PSS) {
        const parameters = elementAt(identifier.content, oid.end);

        return `rsassa-pss-${parameters?.tag === SEQUENCE ? pssHash(parameters.content) : "sha1"}`;
    }

    return NAMES[dotted] ?? dotted;
};

export { signatureAlgorithmOf };
