import type { DnssecAnswer, DnsAnswer, DomainRecords, HttpScan } from "@/lib/site-check/http-types";
import { notTestedResult } from "@/lib/site-check/scan/scan";
import type { Basis, RuleResult } from "@/lib/site-check/types";

/**
 * What the rules on the DNS records of the domain share (CAA, DNSSEC, MTA-STS, TLS-RPT): they read `scan.domainRecords` and, like the SPF and DMARC rules, tell a name that has no
 * record from a lookup that gave no answer. A SERVFAIL, a timeout or an unreadable answer is "not tested", never "missing". A query that was not made (no client for it, a site on a
 * shared hosting suffix) gives no result at all. A query the run chose not to make (the DS query of the free check) is "not tested" with its own reason.
 */

type RecordField = "caa" | "dnssec" | "mtaSts" | "tlsRpt";

/** Sources of the CAA rules. */
const CAA_BASIS: Basis[] = [
    {
        kind: "guidance",
        readOn: "2026-12-21",
        reference: "RFC 8659 (DNS CAA) sections 3 and 4",
        referenceDe: "RFC 8659 (DNS CAA) Abschnitte 3 und 4",
        url: "https://www.rfc-editor.org/rfc/rfc8659.html",
    },
];

/** Sources of the DNSSEC rules: the RFCs that define the chain of trust and the DS record. */
const DNSSEC_BASIS: Basis[] = [
    {
        kind: "guidance",
        readOn: "2026-12-21",
        reference: "RFC 4033 (DNS Security Introduction and Requirements) and RFC 4034 section 5 (DS resource record)",
        referenceDe: "RFC 4033 (DNS Security Introduction and Requirements) und RFC 4034 Abschnitt 5 (DS-Eintrag)",
        url: "https://www.rfc-editor.org/rfc/rfc4034.html#section-5",
    },
];

const HEX_BYTE = /[\da-f]{2}/gi;
const CAA_TEXT_TAG = /^\d+\s+([\da-z]+)\s/i;
const CAA_GENERIC_RDATA = /^\\#\s+\d+\s+([\da-f\s]+)$/i;

/** The property tag of a CAA record in its text form (`0 issue "ca.example"`) or in the generic form of RFC 3597 (flags byte, tag length, tag); undefined when it cannot be read. */
const caaTagOf = (record: string): string | undefined => {
    const text = CAA_TEXT_TAG.exec(record.trim());

    if (text !== null) {
        return text[1]?.toLowerCase();
    }

    const bytes = (CAA_GENERIC_RDATA.exec(record.trim())?.[1] ?? "").match(HEX_BYTE)?.map((pair) => Number.parseInt(pair, 16)) ?? [];
    const length = bytes[1];

    return length === undefined || length === 0 || bytes.length < 2 + length ? undefined : String.fromCodePoint(...bytes.slice(2, 2 + length)).toLowerCase();
};

/**
 * Whether the CAA records restrict issuance: one has the tag `issue` or `issuewild`. RFC 8659 section 3: a Relevant RRset with only `iodef` (or tags the CA does not know) does not
 * restrict issuance, so it is no better than none. A record whose tag cannot be read counts as restricting, so an unreadable answer is never reported as missing.
 */
const restrictsIssuance = (records: string[]): boolean =>
    records.some((record) => {
        const tag = caaTagOf(record);

        return tag === undefined || tag === "issue" || tag === "issuewild";
    });

type Answered<Field extends RecordField> = Exclude<NonNullable<DomainRecords[Field]>, { status: "failed" | "not-asked" }>;

/**
 * Runs a check on one kind of record. Silent when no lookup was made. When the answer did not come, the rule that `isReportingGaps` says so ("not tested"); the other rules of the same
 * record stay silent, so one gap is one line in the report.
 */
const withDomainRecord = <Field extends RecordField>(
    scan: HttpScan,
    field: Field,
    isReportingGaps: boolean,
    evaluate: (answer: Answered<Field>, records: DomainRecords) => RuleResult[],
): RuleResult[] => {
    const { domainRecords } = scan;
    const answer: DnsAnswer | DnssecAnswer | undefined = domainRecords?.[field];

    if (domainRecords === undefined || answer === undefined) {
        return [];
    }

    if (answer.status === "not-asked") {
        return isReportingGaps ? [notTestedResult([domainRecords.domain], "not-in-free-check")] : [];
    }

    if (answer.status === "failed") {
        return isReportingGaps ? [notTestedResult([domainRecords.domain], "lookup-failed")] : [];
    }

    return evaluate(answer as Answered<Field>, domainRecords);
};

export { CAA_BASIS, DNSSEC_BASIS, restrictsIssuance, withDomainRecord };
