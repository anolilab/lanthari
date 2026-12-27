import type { HttpScan } from "@/lib/site-check/http-types";
import { CERTIFICATE_BASIS, weakParts } from "@/lib/site-check/rules/technical/certificate-key";
import { incompleteFor, notTestedResult, startPage } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * A certificate the start page's server sent (the leaf or an intermediate) has an RSA key under 2048 bits, a DSA key, or an MD2, MD4, MD5 or SHA-1 signature. The first such certificate is named.
 * When none is weak but the chain, or the signature of one of its certificates, could not be read, the rule says "not tested", and the certificate information rule is silent: an algorithm
 * that was not read is never a pass. It also speaks for the start page's certificate family in the service (`rule-families.ts`). A start page that could not be judged is said once by `technical-tls-modern`.
 */

const certificateAlgorithmWeak: RuleDefinition<HttpScan> = {
    basis: CERTIFICATE_BASIS,
    evaluate: (scan) => {
        const start = startPage(scan);
        const certificate = start?.certificate;

        if (start === undefined || certificate === undefined || incompleteFor(scan, ["start"]).length > 0) {
            return [];
        }

        const weak = certificate.chain?.map((key) => weakParts(key)).find((parts) => parts.length > 0);

        if (weak !== undefined) {
            return [{ state: "found", values: { url: start.finalUrl, weak: weak.join(", ") } }];
        }

        return certificate.chain === undefined || certificate.chain.some((key) => key.signature === undefined)
            ? [notTestedResult([start.finalUrl], "unknown")]
            : [];
    },
    fix: {
        change: {
            de: "Ein neues Zertifikat mit einem Schlüssel ausstellen lassen, der heute üblich ist: ECDSA mit P-256 oder RSA mit mindestens 2048 Bit, signiert mit SHA-256 oder stärker. Wenn ein Zwischenzertifikat betroffen ist, die Kette der Zertifizierungsstelle neu herunterladen und auf dem Server austauschen.",
            en: "Have a new certificate issued with a key that is customary today: ECDSA with P-256 or RSA with at least 2048 bits, signed with SHA-256 or stronger. If an intermediate certificate is affected, download the certification authority's chain again and replace it on the server.",
        },
        location: "hosting",
        verify: {
            de: "`openssl s_client -connect <host>:443 -showcerts` und `openssl x509 -noout -text` zeigen für jedes Zertifikat `Public-Key: (2048 bit)` oder mehr beziehungsweise eine EC-Kurve und `Signature Algorithm: ... sha256` oder stärker.",
            en: "`openssl s_client -connect <host>:443 -showcerts` and `openssl x509 -noout -text` show `Public-Key: (2048 bit)` or more, or an EC curve, and `Signature Algorithm: ... sha256` or stronger for each certificate.",
        },
    },
    group: "technical",
    id: "technical-certificate-algorithm-weak",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Ein Zertifikat in der Kette, die `{url}` ausliefert, nutzt {weak}. Als veraltet gelten RSA-Schlüssel unter 2048 Bit, DSA-Schlüssel und Signaturen mit MD2, MD4, MD5 oder SHA-1. Die Baseline Requirements lassen sie für neue Zertifikate nicht mehr zu, und auch ohne Quantencomputer gelten sie als gebrochen oder bald brechbar.",
            recommendation: "Das Zertifikat durch eines mit einem heute üblichen Schlüssel und einer SHA-256-Signatur ersetzen.",
            title: "Ein Zertifikat der Kette nutzt einen veralteten Schlüssel oder eine veraltete Signatur",
        },
        en: {
            observation:
                "A certificate in the chain that `{url}` serves uses {weak}. RSA keys under 2048 bits, DSA keys and signatures with MD2, MD4, MD5 or SHA-1 count as outdated. The Baseline Requirements no longer allow them for new certificates, and even without quantum computers they count as broken or soon breakable.",
            recommendation: "Replace the certificate with one that has a key customary today and a SHA-256 signature.",
            title: "A certificate in the chain uses an outdated key or signature",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-tls",
};

export default certificateAlgorithmWeak;
