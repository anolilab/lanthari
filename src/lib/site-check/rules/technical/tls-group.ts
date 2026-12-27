import type { HttpScan, PageResponse } from "@/lib/site-check/http-types";
import { incompleteFor, startPage } from "@/lib/site-check/scan/scan";
import type { Basis, RuleResult } from "@/lib/site-check/types";

/**
 * What the TLS rules on the key exchange share. The facts come from the handshake of the start page that the check makes anyway (`fetch.server.ts`): no connection is added. The
 * checker offers the TLS library's default groups, which with OpenSSL 3.5 and later include the hybrid group X25519MLKEM768 and no other hybrid one (read from the ClientHello itself), so "not negotiated" says that this
 * server chose another group for this request, and nothing about a server that supports only SecP256r1MLKEM768 or SecP384r1MLKEM1024. The start page's own gaps are said once by
 * `technical-tls-modern`, so these rules stay silent for them.
 */

const HYBRID_GROUP = /^(?:X25519MLKEM768|SecP256r1MLKEM768|SecP384r1MLKEM1024)$/;

const TLS_BASIS: Basis[] = [
    {
        kind: "guidance",
        readOn: "2026-12-21",
        reference: "RFC 8446 (TLS 1.3) section 4.2.7 (supported groups)",
        referenceDe: "RFC 8446 (TLS 1.3) Abschnitt 4.2.7 (unterstützte Gruppen)",
        url: "https://www.rfc-editor.org/rfc/rfc8446.html#section-4.2.7",
    },
    {
        kind: "guidance",
        readOn: "2026-12-21",
        reference: "RFC 10024 (hybrid key agreement for TLS 1.3: X25519MLKEM768, SecP256r1MLKEM768, SecP384r1MLKEM1024), August 2026",
        referenceDe: "RFC 10024 (hybrider Schlüsselaustausch für TLS 1.3: X25519MLKEM768, SecP256r1MLKEM768, SecP384r1MLKEM1024), August 2026",
        url: "https://www.rfc-editor.org/rfc/rfc10024.html",
    },
    {
        kind: "guidance",
        readOn: "2026-12-21",
        reference: "NIST FIPS 203 (ML-KEM), 13 August 2024",
        referenceDe: "NIST FIPS 203 (ML-KEM), 13. August 2024",
        url: "https://csrc.nist.gov/pubs/fips/203/final",
    },
    {
        kind: "guidance",
        readOn: "2026-12-21",
        reference: "BSI TR-02102 page on TR-02102-2 (Verwendung von Transport Layer Security), version 2026-01: note on the hybrid groups",
        referenceDe: "BSI-Seite zur TR-02102 und TR-02102-2 (Verwendung von Transport Layer Security), Version 2026-01: Hinweis zu den hybriden Gruppen",
        url: "https://www.bsi.bund.de/dok/TR-02102",
    },
];

/** True for the hybrid groups of RFC 10024 (a post-quantum KEM with an elliptic curve). Pure ML-KEM groups and the earlier Kyber drafts are not among them. */
const isHybridGroup = (group: string): boolean => HYBRID_GROUP.test(group);

/**
 * Runs a check on the group the start page's handshake agreed on. Silent for a start page that was not read or did not come over TLS 1.3 (below 1.3 there is no hybrid group to
 * negotiate, which the TLS 1.3 rule says) and for a transport that gave no facts. When the handshake named no group (a finite-field group has no name here) or the checker's
 * ClientHello did not offer the hybrid group (`tls-client-hello.ts`), the check cannot say "not negotiated" either. A "not tested" row for that on every run would make every run
 * partial, so the rule that `isReportingGaps` says it as a "not applicable" row with the reason `group-unknown` or `hybrid-not-offered`: no gap, but the service reads the row and keeps an earlier
 * finding about the group open instead of closing it as fixed.
 */
const withTlsGroup = (scan: HttpScan, isReportingGaps: boolean, evaluate: (group: string, start: PageResponse) => RuleResult[]): RuleResult[] => {
    const start = startPage(scan);

    if (start === undefined || incompleteFor(scan, ["start"]).length > 0 || start.tls !== "TLSv1.3" || start.tlsFacts === undefined) {
        return [];
    }

    const { group, hybridOffered } = start.tlsFacts;

    if (!hybridOffered || group === undefined) {
        const reason = hybridOffered ? "group-unknown" : "hybrid-not-offered";

        return isReportingGaps ? [{ state: "not-applicable", values: { count: 1, reason, url: start.finalUrl } }] : [];
    }

    return evaluate(group, start);
};

export { isHybridGroup, TLS_BASIS, withTlsGroup };
