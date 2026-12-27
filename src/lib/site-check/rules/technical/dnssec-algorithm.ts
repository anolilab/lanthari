import type { DnssecAnswer } from "@/lib/site-check/http-types";
import type { Basis } from "@/lib/site-check/types";

/**
 * What the two rules on the algorithms of a signed domain share. The algorithm numbers and digest types come from the domain's DS records (the algorithm of a DS record is the algorithm of
 * the key it covers). The IANA registries are the canonical list since RFC 9904 (November 2025) moved the recommendations there and obsoleted RFC 8624; RFC 9905 deprecates RSASHA1 and
 * RSASHA1-NSEC3-SHA1 for signing. Read on 2026-12-21: "DNS Security Algorithm Numbers" (updated 2026-12-03) and "DS RR Type Digest Algorithms" (updated 2026-01-13).
 */

const DNSSEC_ALGORITHM_BASIS: Basis[] = [
    {
        kind: "guidance",
        readOn: "2026-12-21",
        reference: "IANA registry DNS Security Algorithm Numbers and DS RR Type Digest Algorithms, with RFC 9904 and RFC 9905",
        referenceDe: "IANA-Liste der DNSSEC-Algorithmen und der DS-Prüfsummen, mit RFC 9904 und RFC 9905",
        url: "https://www.iana.org/assignments/dns-sec-alg-numbers/dns-sec-alg-numbers.xhtml",
    },
    {
        kind: "guidance",
        readOn: "2026-12-21",
        reference: "NIST FIPS 204 (ML-DSA), 13 August 2024",
        referenceDe: "NIST FIPS 204 (ML-DSA), 13. August 2024",
        url: "https://csrc.nist.gov/pubs/fips/204/final",
    },
];

const ALGORITHM_NAMES: Readonly<Record<number, string>> = {
    1: "RSAMD5",
    3: "DSA",
    5: "RSASHA1",
    6: "DSA-NSEC3-SHA1",
    7: "RSASHA1-NSEC3-SHA1",
    8: "RSASHA256",
    10: "RSASHA512",
    12: "ECC-GOST",
    13: "ECDSAP256SHA256",
    14: "ECDSAP384SHA384",
    15: "ED25519",
    16: "ED448",
    17: "SM2SM3",
    18: "MLDSA44",
    19: "MTLMLDSA44",
    23: "ECC-GOST12",
};
const DIGEST_NAMES: Readonly<Record<number, string>> = { 0: "Reserved", 1: "SHA-1", 2: "SHA-256", 3: "GOST R 34.11-94", 4: "SHA-384" };

/** The algorithms of the registry that are post-quantum signatures: ML-DSA-44 and its Merkle tree variant. */
const POST_QUANTUM_ALGORITHMS: ReadonlySet<number> = new Set([18, 19]);
/** Algorithms the registry marks "MUST NOT" or "NOT RECOMMENDED" for signing. */
const LEGACY_ALGORITHMS: ReadonlySet<number> = new Set([1, 3, 5, 6, 7, 10, 12]);
/** Digest types the registry marks "MUST NOT" for a delegation: 0 (CDS only), 1 (SHA-1) and 3 (GOST R 34.11-94). */
const LEGACY_DIGESTS: ReadonlySet<number> = new Set([0, 1, 3]);

const named = (value: number, names: Readonly<Record<number, string>>): string => `${names[value] ?? "?"} (${String(value)})`;

const unique = (values: number[]): number[] => [...new Set(values)].sort((left, right) => left - right);

interface DnssecAlgorithms {
    /** The algorithms and digest types in use, as `RSASHA256 (8)`, joined. */
    used: string;
    /** True when a DS record names a post-quantum signature algorithm (ML-DSA-44): the note that none of the algorithms is quantum-safe would then be wrong. */
    postQuantum: boolean;
    /** The ones the registry marks as not to be used for new signatures, joined; empty when there are none. A legacy algorithm counts only when no current one signs next to it (a rollover), the same for digests. */
    legacy: string;
}

/** The algorithms and digest types of a signed domain, or undefined when the domain is not signed or no number could be read from its DS records. */
const dnssecAlgorithms = (answer: Extract<DnssecAnswer, { status: "ok" }>): DnssecAlgorithms | undefined => {
    const algorithms = unique(answer.algorithms);
    const digests = unique(answer.digestTypes);

    if (!answer.signed || (algorithms.length === 0 && digests.length === 0)) {
        return undefined;
    }

    const algorithmsLegacy = algorithms.every((value) => LEGACY_ALGORITHMS.has(value)) ? algorithms : [];
    const digestsLegacy = digests.every((value) => LEGACY_DIGESTS.has(value)) ? digests : [];

    return {
        postQuantum: algorithms.some((value) => POST_QUANTUM_ALGORITHMS.has(value)),
        legacy: [...algorithmsLegacy.map((value) => named(value, ALGORITHM_NAMES)), ...digestsLegacy.map((value) => named(value, DIGEST_NAMES))].join(", "),
        used: [...algorithms.map((value) => named(value, ALGORITHM_NAMES)), ...digests.map((value) => named(value, DIGEST_NAMES))].join(", "),
    };
};

export { DNSSEC_ALGORITHM_BASIS, dnssecAlgorithms };
