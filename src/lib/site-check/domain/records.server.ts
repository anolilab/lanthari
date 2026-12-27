import { isIP } from "node:net";

import { registrableDomain } from "@/lib/public-url/public-suffix";
import { dohClient } from "@/lib/site-check/domain/doh.server";
import type { DnsClient } from "@/lib/site-check/domain/mail.server";
import { answer, isReserved, systemClient, TIMEOUT_MS, withSecondOpinion } from "@/lib/site-check/domain/mail.server";
import type { DnsAnswer, DnssecAnswer, DomainRecords } from "@/lib/site-check/http-types";

/**
 * What a domain's DNS says beyond its mail records: the CAA records, the DS records that DNSSEC rests on, and the TXT records of MTA-STS and TLS-RPT. Only names built from the
 * registrable domain of the site are asked (`_mta-sts.`, `_smtp._tls.` plus it), with two exceptions that never leave the system's DNS: the CAA records are looked up at the site's
 * host and every name between it and the domain, because RFC 8659 section 3 has the lookup climb the tree. The second opinion of the public DNS services over HTTPS (`doh.server.ts`)
 * is asked for the registrable domain only, never for the host.
 *
 * Why DS is asked over HTTPS: Node's resolver has no query for DS or DNSKEY records. The DS record is answered from the parent zone, so a broken chain below it and the resolver's AD flag are
 * not looked at: the check says whether a DS record is published, not whether DNSSEC works for the domain. The query goes to the services of `doh.server.ts` only when the caller says so
 * (`dsLookup`, which the service's runs say and the free check does not), with the same registrable domain that those services already receive for the mail records. Without it the field says
 * `not-asked` and the rules report "not tested", and without a client that has no `resolveDs` (a test's fake DNS, the system's DNS) the field is missing and no rule says anything about DNSSEC.
 *
 * The TXT records of MTA-STS and TLS-RPT are asked only when the caller says the domain has mail exchangers (`mailTransport`, default true): for any other domain they are never asked,
 * which also keeps their second opinion from going to the public services for a name that has no mail.
 *
 * A lookup never throws and never holds up a run. A SERVFAIL, a timeout or an unreadable answer is a `failed` answer and the rules report it as not tested. It is never an empty
 * answer: only a name that exists and has no record of the kind (NODATA) or does not exist (NXDOMAIN) is `ok` with no records.
 *
 * A site on a shared hosting suffix (`site.netlify.app`) gets no lookup: the zone of the suffix belongs to the provider, so a missing CAA or DS record there is not the site owner's.
 */

/**
 * The CAA records at the nearest name that has one. All names are asked at once, so a resolver that drops CAA queries costs one timeout and not one per name; the answer is then read
 * from the host upwards, as RFC 8659 section 3 has it: the first name with records wins, and a name that failed counts only when no name above it has records.
 */
const caaClimb = async (names: string[], ask: (name: string) => Promise<ReadonlyArray<string>>, timeoutMs: number): Promise<DnsAnswer> => {
    const answers = await Promise.all(names.map(async (name) => answer(async () => [...(await ask(name))], timeoutMs)));
    const found = answers.find((entry) => entry.status === "ok" && entry.records.length > 0);

    return found ?? answers.find((entry) => entry.status === "failed") ?? { records: [], status: "ok" };
};

/** The names a CAA lookup for `host` asks, from the host up to the registrable domain. */
const climbNames = (host: string, domain: string): string[] => {
    const labels = host.split(".");
    const names: string[] = [];

    for (let start = 0; start < labels.length; start += 1) {
        const name = labels.slice(start).join(".");

        names.push(name);

        if (name === domain) {
            return names;
        }
    }

    // A host that is not under its registrable domain by name (never expected): only the domain is asked.
    return [domain];
};

const dnssecOf = (records: DnsAnswer): DnssecAnswer => {
    if (records.status === "failed") {
        return records;
    }

    const parsed = records.records.map((line) => line.split(" ").map((part) => (part === "" ? undefined : Number(part))));

    // Each line is `algorithm digesttype`, with a part missing when the answer's text could not be read.
    return {
        algorithms: parsed.flatMap(([algorithm]) => (algorithm === undefined || Number.isNaN(algorithm) ? [] : [algorithm])),
        digestTypes: parsed.flatMap(([, digestType]) => (digestType === undefined || Number.isNaN(digestType) ? [] : [digestType])),
        signed: records.records.length > 0,
        status: "ok",
    };
};

/**
 * The domain records of `host`. Undefined when the host is not a name worth asking about: an IP address, a name on a shared hosting suffix, and, with the system's DNS,
 * a reserved test name. A client passed in is asked for any name, so a test can use one; `secondOpinion` defaults to the public DNS services with the system's DNS and to none otherwise.
 * `dsLookup: false` leaves out the DS query only; the second opinion of the mail and CAA records stays as it is.
 */
const lookupDomainRecords = async (
    host: string,
    dns?: DnsClient,
    timeoutMs = TIMEOUT_MS,
    secondOpinion?: DnsClient,
    { dsLookup = true, mailTransport = true }: { dsLookup?: boolean; mailTransport?: boolean } = {},
): Promise<DomainRecords | undefined> => {
    if (isIP(host) !== 0 || (dns === undefined && isReserved(host))) {
        return undefined;
    }

    const domain = registrableDomain(host, { privateSuffixes: false });

    if (domain !== registrableDomain(host)) {
        return undefined;
    }

    const client = dns ?? systemClient();
    const other = secondOpinion ?? (dns === undefined ? dohClient() : undefined);
    const txt = async (name: string): Promise<string[]> => (await client.resolveTxt(name)).map((chunks) => chunks.join(""));
    const otherTxt = async (name: string): Promise<string[]> => (await other?.resolveTxt(name))?.map((chunks) => chunks.join("")) ?? [];
    const asked = async (name: string): Promise<DnsAnswer> =>
        withSecondOpinion(await answer(async () => txt(name), timeoutMs), async () => otherTxt(name), timeoutMs);
    const askDs = dsLookup ? other?.resolveDs : undefined;
    const askCaa = async (): Promise<DnsAnswer | undefined> => {
        const askSystem = client.resolveCaa;

        if (askSystem === undefined) {
            return undefined;
        }

        const first = await caaClimb(climbNames(host.toLowerCase().replace(/\.$/, ""), domain), askSystem, timeoutMs);

        // An empty or failed climb on the system's DNS is asked again of the public services for the domain only; their records are used when they have any.
        if (other?.resolveCaa === undefined || (first.status === "ok" && first.records.length > 0)) {
            return first;
        }

        const ask = other.resolveCaa;
        const second = await answer(async () => [...(await ask(domain))], timeoutMs);

        return second.status === "ok" && second.records.length > 0 ? second : first;
    };
    const [caa, mtaSts, tlsRpt, dnssec] = await Promise.all([
        askCaa(),
        mailTransport ? asked(`_mta-sts.${domain}`) : undefined,
        mailTransport ? asked(`_smtp._tls.${domain}`) : undefined,
        askDs === undefined
            ? undefined
            : answer(async () => (await askDs(domain)).map((record) => `${record.algorithm ?? ""} ${record.digestType ?? ""}`), timeoutMs),
    ]);

    // The query that would have been made and was not (the free check): the rules say "not tested", not "nothing found".
    const dnssecAnswer: DnssecAnswer | undefined = dnssec === undefined ? undefined : dnssecOf(dnssec);
    const dnssecField = dnssecAnswer ?? (!dsLookup && other?.resolveDs !== undefined ? ({ status: "not-asked" } as const) : undefined);

    return {
        ...(caa !== undefined && { caa }),
        domain,
        ...(dnssecField !== undefined && { dnssec: dnssecField }),
        ...(mtaSts !== undefined && { mtaSts }),
        ...(tlsRpt !== undefined && { tlsRpt }),
    };
};

export { lookupDomainRecords };
