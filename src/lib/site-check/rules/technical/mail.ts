import registrableDomain from "@/lib/public-url/domain";
import type { DnsAnswer, HttpScan, MailRecords } from "@/lib/site-check/http-types";
import { findLegalPages } from "@/lib/site-check/legal/pages";
import { emailsIn, linkedContacts } from "@/lib/site-check/rules/seo/contact";
import { parsedBody } from "@/lib/site-check/scan/html";
import { notTestedResult } from "@/lib/site-check/scan/scan";
import type { Basis, RuleResult } from "@/lib/site-check/types";

/**
 * What the SPF and DMARC rules share: whether the check applies to the site, and how to read the two records.
 *
 * The check applies when the domain has mail exchangers, or when the imprint gives an e-mail address on that domain: a
 * domain that neither receives nor is named as a sender has nothing to protect. A record the rules cannot judge (two SPF
 * records, an SPF record that hands over to another domain with `redirect=`, a DMARC record without a policy) gives no
 * observation, neither a finding nor an ok.
 */

const SPF_START = /^v=spf1(?:\s|$)/i;
const DMARC_START = /^v=DMARC1[\t ]*(?:;|$)/i;
const ALL_TERM = /^([+?~-]?)all$/i;
const WHITESPACE = /\s+/;
const TAG_SEPARATOR = ";";

/** The sources the mail rules rest on. The BSI guideline on e-mail authentication says what the records are for; the RFCs say what they mean. */
const MAIL_BASIS: Basis[] = [
    {
        kind: "guidance",
        readOn: "2026-12-05",
        reference: "BSI TR-03182 E-Mail-Authentifizierung",
        referenceEn: "BSI TR-03182 Email Authentication",
        url: "https://www.bsi.bund.de/dok/TR-03182",
    },
    {
        kind: "guidance",
        readOn: "2026-12-05",
        reference: "RFC 7208 (SPF) sections 3.2, 4.6.2 and 5.1",
        referenceDe: "RFC 7208 (SPF) Abschnitte 3.2, 4.6.2 und 5.1",
        url: "https://www.rfc-editor.org/rfc/rfc7208.html",
    },
    {
        kind: "guidance",
        readOn: "2026-12-05",
        reference: "RFC 7489 (DMARC) sections 6.1 and 6.3",
        referenceDe: "RFC 7489 (DMARC) Abschnitte 6.1 und 6.3",
        url: "https://www.rfc-editor.org/rfc/rfc7489.html",
    },
];

/** The domains of the e-mail addresses the imprint shows, as registrable domains in lower case. */
const imprintEmailDomains = (scan: HttpScan): string[] => {
    const page = findLegalPages(scan).find((entry) => entry.kind === "imprint")?.page;

    if (page === undefined) {
        return [];
    }

    const parsed = parsedBody(page);

    return [...emailsIn(parsed.text), ...linkedContacts(parsed, "mailto:")]
        .map((email) => email.slice(email.lastIndexOf("@") + 1).toLowerCase())
        .filter((host) => host.includes("."))
        .map((host) => registrableDomain(host));
};

/** A null MX (RFC 7505, a single `.`) says the domain takes no mail. */
const hasMailExchanger = (answer: DnsAnswer): boolean => answer.status === "ok" && answer.records.some((exchange) => exchange !== "" && exchange !== ".");

/** `yes`: the domain handles mail. `no`: it does not, or the lookup was not made. `unknown`: the MX lookup failed and the imprint does not settle it. */
const mailApplies = (scan: HttpScan): "no" | "unknown" | "yes" => {
    const { mailRecords } = scan;

    if (mailRecords === undefined) {
        return "no";
    }

    if (hasMailExchanger(mailRecords.mx) || imprintEmailDomains(scan).includes(mailRecords.domain)) {
        return "yes";
    }

    return mailRecords.mx.status === "failed" ? "unknown" : "no";
};

/**
 * Runs a check on one of the two records. Silent when mail does not apply or no lookup was made. When the answer did not
 * come, the rule that `isReportingGaps` says so ("not tested"); the other rules of the same record stay silent, so one gap is
 * one line in the report.
 */
const withMailRecord = (
    scan: HttpScan,
    record: "dmarc" | "spf",
    isReportingGaps: boolean,
    evaluate: (texts: string[], mail: MailRecords) => RuleResult[],
): RuleResult[] => {
    const { mailRecords } = scan;
    const applies = mailApplies(scan);

    if (mailRecords === undefined || applies === "no") {
        return [];
    }

    // A failed MX lookup is one gap for the whole domain, said once by the SPF rule.
    if (applies === "unknown") {
        return isReportingGaps && record === "spf" ? [notTestedResult([mailRecords.domain], "lookup-failed")] : [];
    }

    const answer = mailRecords[record];

    if (answer.status === "failed") {
        return isReportingGaps ? [notTestedResult([mailRecords.domain], "lookup-failed")] : [];
    }

    return evaluate(answer.records, mailRecords);
};

type SpfVerdict = { kind: "missing" } | { ending: string; kind: "permissive" } | { ending: string; kind: "strict" } | { kind: "unclear" };

/**
 * The SPF record's verdict. `-all` and `~all` are strict. `+all`, `all` and `?all` allow anyone, or say nothing, so they are
 * permissive. A record with no `all` (nothing is said about senders that match no mechanism) or with `redirect=` is not
 * judged, as is a domain with two SPF records, which RFC 7208 section 3.2 forbids.
 */
const spfVerdict = (texts: string[]): SpfVerdict => {
    const records = texts.filter((text) => SPF_START.test(text.trim()));

    if (records.length === 0) {
        return { kind: "missing" };
    }

    const [record] = records;
    const terms = (record ?? "").trim().split(WHITESPACE).slice(1);

    if (records.length > 1 || terms.some((term) => term.toLowerCase().startsWith("redirect="))) {
        return { kind: "unclear" };
    }

    const match = terms.map((term) => ALL_TERM.exec(term)).find((entry) => entry !== null);

    if (match === undefined) {
        return { kind: "unclear" };
    }

    const ending = `${match[1] === "" ? "+" : (match[1] ?? "")}all`;

    return match[1] === "-" || match[1] === "~" ? { ending, kind: "strict" } : { ending, kind: "permissive" };
};

type DmarcVerdict = { kind: "enforcing"; policy: "quarantine" | "reject" } | { kind: "missing" } | { kind: "none" } | { kind: "unclear" };

/** The DMARC record's verdict: its `p` tag (RFC 7489 section 6.3). Two records or no readable policy are not judged. */
const dmarcVerdict = (texts: string[]): DmarcVerdict => {
    const records = texts.filter((text) => DMARC_START.test(text.trim()));

    if (records.length === 0) {
        return { kind: "missing" };
    }

    const policy = (records[0] ?? "")
        .trim()
        .split(TAG_SEPARATOR)
        .map((tag) => tag.split("=").map((part) => part.trim().toLowerCase()))
        .find(([name]) => name === "p")?.[1];

    if (records.length > 1) {
        return { kind: "unclear" };
    }

    if (policy === "none") {
        return { kind: "none" };
    }

    return policy === "quarantine" || policy === "reject" ? { kind: "enforcing", policy } : { kind: "unclear" };
};

export type { DmarcVerdict, SpfVerdict };
export { dmarcVerdict, hasMailExchanger, imprintEmailDomains, MAIL_BASIS, mailApplies, spfVerdict, withMailRecord };
