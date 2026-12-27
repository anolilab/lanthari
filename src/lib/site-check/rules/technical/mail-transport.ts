import type { DnsAnswer, DomainRecords, HttpScan } from "@/lib/site-check/http-types";
import { withDomainRecord } from "@/lib/site-check/rules/technical/domain-records";
import { hasMailExchanger, mailApplies } from "@/lib/site-check/rules/technical/mail";
import { notTestedResult } from "@/lib/site-check/scan/scan";
import type { Basis, RuleResult } from "@/lib/site-check/types";

/**
 * What the MTA-STS and TLS-RPT rules share. Both apply to a domain that has mail exchangers (a null MX says the domain takes no mail, and the imprint's address is not enough here:
 * these records are about the servers that receive mail, not about who sends it). The records are read as RFC 8461 section 3.1 and RFC 8460 section 3 define them. The policy file
 * of MTA-STS lives on `mta-sts.` plus the domain, a host that no verification proves, so this check does not ask for it: only the DNS record is read.
 */

const STS_RECORD = /^v=STSv1\s*;/;
const STS_ID = /(?:^|;)\s*id=[\dA-Za-z]{1,32}\s*(?:;|$)/;
const TLS_RPT_RECORD = /^v=TLSRPTv1\s*;/;

const MAIL_TRANSPORT_BASIS: Basis[] = [
    {
        kind: "guidance",
        readOn: "2026-12-21",
        reference: "RFC 8461 (SMTP MTA-STS) sections 3.1 and 3.2",
        referenceDe: "RFC 8461 (SMTP MTA-STS) Abschnitte 3.1 und 3.2",
        url: "https://www.rfc-editor.org/rfc/rfc8461.html",
    },
    {
        kind: "guidance",
        readOn: "2026-12-21",
        reference: "RFC 8460 (SMTP TLS Reporting) section 3",
        referenceDe: "RFC 8460 (SMTP TLS Reporting) Abschnitt 3",
        url: "https://www.rfc-editor.org/rfc/rfc8460.html",
    },
];

type MtaStsVerdict = "missing" | "present" | "unclear";

/**
 * The MTA-STS record's verdict. RFC 8461 section 3.1: records that do not begin with `v=STSv1;` are discarded, and when the number of remaining records is not one, or the record has
 * no valid `id`, a sender takes the domain to have no policy. Two records or one without an id are "unclear", which no rule reports: that is a broken record, not a missing one.
 */
const mtaStsVerdict = (texts: string[]): MtaStsVerdict => {
    const records = texts.map((text) => text.trim()).filter((text) => STS_RECORD.test(text));

    if (records.length === 0) {
        return "missing";
    }

    return records.length === 1 && STS_ID.test(records[0] ?? "") ? "present" : "unclear";
};

/** True when a TLS-RPT record (`v=TLSRPTv1;`) is published. */
const hasTlsRptRecord = (texts: string[]): boolean => texts.some((text) => TLS_RPT_RECORD.test(text.trim()));

/**
 * Runs a check on one of the two records of a domain that has mail exchangers. Silent when mail does not apply (no MX, a null MX) or the lookup was not made. When the answer did not
 * come, the rule that `isReportingGaps` says so. A failed MX lookup is a gap for these records too: the SPF rule says it when the imprint does not settle whether the domain has mail
 * (and the service holds the family's findings open for it, `rule-families.ts`), and when the imprint names an address on the domain, so that the SPF rule has no gap to say, the MTA-STS
 * rule says it once.
 */
const withMailTransport = (
    scan: HttpScan,
    field: "mtaSts" | "tlsRpt",
    isReportingGaps: boolean,
    evaluate: (answer: Extract<DnsAnswer, { status: "ok" }>, records: DomainRecords) => RuleResult[],
): RuleResult[] => {
    const { domainRecords, mailRecords } = scan;

    if (domainRecords === undefined || mailRecords === undefined || mailRecords.domain !== domainRecords.domain) {
        return [];
    }

    if (mailRecords.mx.status === "failed") {
        return isReportingGaps && field === "mtaSts" && mailApplies(scan) === "yes" ? [notTestedResult([mailRecords.domain], "lookup-failed")] : [];
    }

    if (!hasMailExchanger(mailRecords.mx)) {
        return [];
    }

    return withDomainRecord(scan, field, isReportingGaps, evaluate);
};

export type { MtaStsVerdict };
export { hasTlsRptRecord, MAIL_TRANSPORT_BASIS, mtaStsVerdict, withMailTransport };
