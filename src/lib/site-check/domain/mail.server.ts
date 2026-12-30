import type { CaaRecord } from "node:dns";
import { Resolver } from "node:dns/promises";
import { isIP } from "node:net";

import registrableDomain from "@/lib/public-url/domain";
import { dohClient } from "@/lib/site-check/domain/doh.server";
import type { DnsAnswer, MailRecords } from "@/lib/site-check/http-types";

/**
 * What a domain's DNS says about its mail: the mail exchangers, the SPF record and the DMARC record. Only the registrable
 * domain and `_dmarc.` plus that domain are asked, over the system's DNS with a 3 second timeout each. A lookup never
 * throws and never holds up a run: an answer that did not come is a `failed` answer, and the rules report it as not tested.
 *
 * With the system's DNS, names under the reserved test top-level domains (RFC 2606) are not asked at all.
 *
 * An empty answer is a claim that a record is missing, and a resolver can make it wrongly (a GitHub runner's resolver answered
 * `ENODATA` for the TXT records of a domain that has them). So with the system's DNS, an empty answer is asked again over HTTPS at
 * public DNS services (`doh.server.ts`), and their records are used when they have any. When they agree, or do not answer, the empty answer stands.
 */

const TIMEOUT_MS = 3000;
const RESERVED_TLDS = new Set(["example", "invalid", "local", "localhost", "test"]);
/** A name that has no records of the asked kind: not an error, an empty answer. */
const EMPTY_CODES = new Set(["ENODATA", "ENOTFOUND", "NODATA", "NOTFOUND"]);

/** One DS record (RFC 4034 section 5): the algorithm of the key it covers and the digest type, as the numbers of the IANA registries. Either is missing when the answer's text could not be read. */
interface DsRecord {
    algorithm?: number | undefined;
    digestType?: number | undefined;
}

/**
 * The DNS queries the lookups make. Tests replace it so they never touch the network. `resolveCaa` and `resolveDs` are optional: a client without one is not asked
 * that question, and the records of that kind are missing from the scan (the rules say nothing), never an empty answer. Node's resolver has no query for DS records, so
 * only the HTTPS client (`doh.server.ts`) has `resolveDs`.
 */
interface DnsClient {
    /** The CAA records of a name, each as text such as `0 issue "ca.example"`. */
    resolveCaa?: ((name: string) => Promise<ReadonlyArray<string>>) | undefined;
    resolveDs?: ((name: string) => Promise<ReadonlyArray<DsRecord>>) | undefined;
    resolveMx: (name: string) => Promise<ReadonlyArray<{ exchange: string }>>;
    resolveTxt: (name: string) => Promise<ReadonlyArray<ReadonlyArray<string>>>;
}

const CAA_TAGS = ["issue", "issuewild", "iodef", "contactemail", "contactphone"] as const;

/** A CAA record in the text form of RFC 8659 section 4.1.1: the flags byte, the tag and the quoted value. */
const caaText = (record: CaaRecord): string => {
    const tag = CAA_TAGS.find((name) => typeof record[name] === "string") ?? "";

    return `${record.critical === 0 ? 0 : 128} ${tag} "${record[tag as (typeof CAA_TAGS)[number]] ?? ""}"`;
};

const clientOf = (resolver: Resolver): DnsClient => {
    return {
        resolveCaa: async (name) => (await resolver.resolveCaa(name)).map((record) => caaText(record)),
        resolveMx: async (name) => resolver.resolveMx(name),
        resolveTxt: async (name) => resolver.resolveTxt(name),
    };
};

const systemClient = (): DnsClient => clientOf(new Resolver({ timeout: TIMEOUT_MS, tries: 1 }));

const codeOf = (error: unknown): string => (error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : "");

const answer = async (query: () => Promise<string[]>, timeoutMs: number): Promise<DnsAnswer> => {
    const signal = AbortSignal.timeout(timeoutMs);
    // A client that ignores its own timeout must not outlive ours.
    const expired = new Promise<never>((_resolve, reject) => {
        signal.addEventListener(
            "abort",
            () => {
                reject(new DOMException("deadline", "TimeoutError"));
            },
            { once: true },
        );
    });

    try {
        return { records: await Promise.race([query(), expired]), status: "ok" };
    } catch (error) {
        if (EMPTY_CODES.has(codeOf(error))) {
            return { records: [], status: "ok" };
        }

        const isTimeout = signal.aborted || codeOf(error) === "ETIMEOUT" || (error instanceof Error && error.name === "TimeoutError");

        return { reason: isTimeout ? "timeout" : "error", status: "failed" };
    }
};

/** The first answer, unless it is empty and the second opinion has records: then the second. A second opinion that fails or agrees changes nothing. */
const withSecondOpinion = async (first: DnsAnswer, ask: () => Promise<string[]>, timeoutMs: number): Promise<DnsAnswer> => {
    if (first.status !== "ok" || first.records.length > 0) {
        return first;
    }

    const second = await answer(ask, timeoutMs);

    return second.status === "ok" && second.records.length > 0 ? second : first;
};

const isReserved = (host: string): boolean => RESERVED_TLDS.has(host.toLowerCase().split(".").at(-1) ?? "");

/**
 * The mail records of the registrable domain of `host`. Undefined when the host is not a name worth asking about: an IP
 * address, and, with the system's DNS, a reserved test name. A client passed in is asked for any name, so a test can use one.
 * `secondOpinion` is asked about an empty answer; it defaults to the public DNS services over HTTPS with the system's DNS and to none with a
 * client passed in.
 */
const lookupMailRecords = async (host: string, dns?: DnsClient, timeoutMs = TIMEOUT_MS, secondOpinion?: DnsClient): Promise<MailRecords | undefined> => {
    if (isIP(host) !== 0 || (dns === undefined && isReserved(host))) {
        return undefined;
    }

    const client = dns ?? systemClient();
    const other = secondOpinion ?? (dns === undefined ? dohClient() : undefined);

    const domain = registrableDomain(host);
    const txt = async (name: string): Promise<string[]> => {
        const records = await client.resolveTxt(name);

        return records.map((chunks) => chunks.join(""));
    };
    const exchanges = async (name: string): Promise<string[]> => {
        const records = await client.resolveMx(name);

        return records.map((entry) => entry.exchange);
    };
    const otherTxt = async (name: string): Promise<string[]> => (await other?.resolveTxt(name))?.map((chunks) => chunks.join("")) ?? [];
    const otherExchanges = async (name: string): Promise<string[]> => (await other?.resolveMx(name))?.map((entry) => entry.exchange) ?? [];
    const asked = async (query: () => Promise<string[]>, again: () => Promise<string[]>): Promise<DnsAnswer> => {
        const first = await answer(query, timeoutMs);

        return other === undefined ? first : withSecondOpinion(first, again, timeoutMs);
    };
    const [mx, spf, dmarc] = await Promise.all([
        asked(
            async () => exchanges(domain),
            async () => otherExchanges(domain),
        ),
        asked(
            async () => txt(domain),
            async () => otherTxt(domain),
        ),
        asked(
            async () => txt(`_dmarc.${domain}`),
            async () => otherTxt(`_dmarc.${domain}`),
        ),
    ]);

    return { dmarc, domain, mx, spf };
};

export type { DnsClient, DsRecord };
export { answer, isReserved, lookupMailRecords, systemClient, TIMEOUT_MS, withSecondOpinion };
