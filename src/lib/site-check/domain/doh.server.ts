import type { DnsClient, DsRecord } from "@/lib/site-check/domain/mail.server";
import { counted } from "@/lib/site-check/timeline";

/**
 * A DNS client that asks over HTTPS (DNS over HTTPS, JSON form) at two public services, one after the other: Cloudflare's,
 * then Google's. It is the second opinion on an empty answer of the system's DNS. HTTPS is used because a runner or a
 * container often refuses plain DNS to outside resolvers (a GitHub runner answered `ECONNREFUSED` on port 53 and served the
 * same names over HTTPS), and because the system resolver that gave the empty answer is the one in doubt.
 *
 * The names asked are the registrable domain of the site that is checked and `_dmarc.`, `_mta-sts.` and `_smtp._tls.` plus it, as with the system's DNS.
 * The DS records of the registrable domain (DNSSEC) are asked here only, in the runs of the service and not only after an empty answer, because Node's resolver has no query for them. The free check does not ask them.
 * A service that fails or answers with an error status is skipped for the next; when both fail, the call throws, which the
 * lookup reads as "no second opinion".
 */

const ENDPOINTS: ReadonlyArray<{ headers: Record<string, string>; service: string; url: string }> = [
    { headers: { accept: "application/dns-json" }, service: "cloudflare", url: "https://cloudflare-dns.com/dns-query" },
    { headers: {}, service: "google", url: "https://dns.google/resolve" },
];

const TYPE_MX = 15;
const TYPE_TXT = 16;
const TYPE_DS = 43;
const TYPE_CAA = 257;
const STATUS_OK = 0;
const STATUS_NXDOMAIN = 3;
const TIMEOUT_MS = 3000;

interface DohAnswer {
    data: string;
    type: number;
}

interface DohResponse {
    Answer?: DohAnswer[];
    Status: number;
}

const isDohResponse = (value: unknown): value is DohResponse =>
    typeof value === "object" && value !== null && "Status" in value && typeof value.Status === "number";

/** The query types, by the name both services take in the `type` parameter. */
type DohType = "CAA" | "DS" | "MX" | "TXT";

const QUOTED = /"((?:[^"\\]|\\.)*)"/g;

/** The text of one TXT record: the quoted chunks of the one service joined, and the unquoted text of the other as it is. */
const textOf = (data: string): string => {
    const chunks = [...data.matchAll(QUOTED)].map((match) => (match[1] ?? "").replaceAll(/\\(.)/g, "$1"));

    return chunks.length > 0 ? chunks.join("") : data;
};

const exchangeOf = (data: string): string => data.trim().split(/\s+/).at(-1)?.replace(/\.$/, "") ?? "";

const failing = (code: string): Error => Object.assign(new Error(code), { code });

const ask = async (fetcher: typeof fetch, endpoint: (typeof ENDPOINTS)[number], name: string, type: DohType): Promise<DohAnswer[]> => {
    const response = await fetcher(`${endpoint.url}?${new URLSearchParams({ name, type }).toString()}`, {
        headers: endpoint.headers,
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    if (!response.ok) {
        throw failing("EHTTP");
    }

    const body: unknown = await response.json();

    if (!isDohResponse(body)) {
        throw failing("EBADRESP");
    }

    // A name that does not exist is an empty answer, as the system's DNS gives it (`ENOTFOUND`); any other status is a failure.
    if (body.Status === STATUS_NXDOMAIN) {
        throw failing("ENOTFOUND");
    }

    if (body.Status !== STATUS_OK) {
        throw failing("ESERVFAIL");
    }

    return body.Answer ?? [];
};

/** The first service's answer; the second is asked only when the first failed (a missing name is an answer, not a failure). */
const firstAnswer = async (fetcher: typeof fetch, name: string, type: DohType): Promise<DohAnswer[]> => {
    let lastError: unknown;

    counted("doh-asked");

    for (const endpoint of ENDPOINTS) {
        try {
            // eslint-disable-next-line no-await-in-loop -- the second service is asked only when the first one failed
            // react-doctor-disable-next-line react-doctor/async-await-in-loop -- the second service is asked only when the first one failed
            const answer = await ask(fetcher, endpoint, name, type);

            counted(`doh-answered:${endpoint.service}`);

            return answer;
        } catch (error) {
            if (error instanceof Error && "code" in error && error.code === "ENOTFOUND") {
                counted(`doh-answered:${endpoint.service}`);

                throw error;
            }

            counted(`doh-failed:${endpoint.service}`);
            lastError = error;
        }
    }

    throw lastError;
};

const HEX_PAIRS = /[\da-f]{2}/gi;
const DS_TEXT = /^(\d+)\s+(\d+)\s+(\d+)\s+[\da-f\s]+$/i;
const GENERIC_RDATA = /^\\#\s+(\d+)\s+([\da-f\s]*)$/i;

/**
 * The algorithm and digest type of one DS record from the text a service returns: the presentation form `keytag algorithm digesttype digest`, or the generic form of
 * RFC 3597 (`\# length hex`), where the first four bytes are the key tag (two), the algorithm and the digest type. Anything else leaves both missing.
 */
const dsOf = (data: string): DsRecord => {
    const text = DS_TEXT.exec(data.trim());

    if (text !== null) {
        return { algorithm: Number(text[2]), digestType: Number(text[3]) };
    }

    const generic = GENERIC_RDATA.exec(data.trim());
    const bytes = (generic?.[2] ?? "").match(HEX_PAIRS)?.map((pair) => Number.parseInt(pair, 16)) ?? [];

    return generic !== null && bytes.length >= 4 ? { algorithm: bytes[2], digestType: bytes[3] } : {};
};

const dohClient = (fetcher: typeof fetch = fetch): DnsClient => {
    return {
        resolveCaa: async (name) => (await firstAnswer(fetcher, name, "CAA")).filter((entry) => entry.type === TYPE_CAA).map((entry) => entry.data.trim()),
        // A name that does not exist is no answer about its DS record: the lookup fails rather than reporting that there is none.
        resolveDs: async (name) => {
            try {
                return (await firstAnswer(fetcher, name, "DS")).filter((entry) => entry.type === TYPE_DS).map((entry) => dsOf(entry.data));
            } catch (error) {
                throw error instanceof Error && "code" in error && error.code === "ENOTFOUND" ? failing("EBADRESP") : error;
            }
        },
        resolveMx: async (name) =>
            (await firstAnswer(fetcher, name, "MX")).filter((entry) => entry.type === TYPE_MX).map((entry) => ({ exchange: exchangeOf(entry.data) })),
        resolveTxt: async (name) => (await firstAnswer(fetcher, name, "TXT")).filter((entry) => entry.type === TYPE_TXT).map((entry) => [textOf(entry.data)]),
    };
};

export { dohClient };
