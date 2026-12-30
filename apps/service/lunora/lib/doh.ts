/**
 * DNS over HTTPS, JSON form: the Worker's only way to see what a name resolves to (it has no socket-level `lookup`). Used for the
 * proof that a site is ours (`lib/verify.ts`) and as the second layer of the check on a chat alert's destination.
 */

export const DOH = "https://cloudflare-dns.com/dns-query";

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

interface DohAnswer {
    Answer?: { data?: string; type?: number }[];
    Status?: number;
}

const A = 1;
const AAAA = 28;
const TIMEOUT_MS = 4000;

const query = async (fetchFn: Fetch, host: string, type: "A" | "AAAA", signal: AbortSignal): Promise<string[] | undefined> => {
    try {
        const response = await fetchFn(`${DOH}?name=${encodeURIComponent(host)}&type=${type}`, { headers: { accept: "application/dns-json" }, redirect: "manual", signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) });

        if (!response.ok) {
            return undefined;
        }

        const body = (await response.json()) as DohAnswer;

        // 0 is NOERROR (an empty answer is "no record of this kind"); anything else, NXDOMAIN and SERVFAIL included, is no answer.
        if (body.Status !== 0) {
            return undefined;
        }

        const wanted = type === "A" ? A : AAAA;

        return (body.Answer ?? []).filter((entry) => entry.type === wanted && typeof entry.data === "string").map((entry) => entry.data as string);
    } catch {
        return undefined;
    }
};

/**
 * Every A and AAAA address of `host`, or undefined when either lookup failed or `signal` ended or the name has none of either kind. A caller
 * that has to be sure treats undefined as a refusal: a lookup that did not answer proves nothing about the name.
 */
export const resolveAddresses = async (fetchFn: Fetch, host: string, signal: AbortSignal = new AbortController().signal): Promise<string[] | undefined> => {
    const [v4, v6] = await Promise.all([query(fetchFn, host, "A", signal), query(fetchFn, host, "AAAA", signal)]);

    if (v4 === undefined || v6 === undefined) {
        return undefined;
    }

    const all = [...v4, ...v6];

    return all.length === 0 ? undefined : all;
};
