/**
 * Proof that a person controls a site, checked three ways: a DNS TXT record, a meta tag on the
 * start page, or a file at a fixed path. Pure logic over an injected `fetch`, so it is tested without a network.
 *
 * The token is per organisation and site (it is stored on the site record), so the same origin verified by
 * one agency proves nothing for another. A fetch follows redirects only within the site's own host
 * (apex and `www`), over https, at most three times, and reads at most 256 KB.
 *
 * What a proof covers (the spike of plan 031, decision 7, read 2026-12-13): exactly the one host the site is stored under
 * (`sites.host`, unique per organisation by `byOrgHost`). Each check asks `_lanthari.<host>` for a TXT record, `https://<host>/`
 * for the meta tag and `https://<host>/.well-known/lanthari.txt` for the file, with that site's own token, and nothing walks up to a
 * parent domain or down to a child. So a verified apex proves neither a subdomain nor a preview host: each of those is a site of
 * its own (own token, own proof, counted against the plan's site limit). The only equivalence is `www.`, in `sameSite`, and it
 * governs which redirects a proof fetch follows, not which hosts are proven. A run takes a site id and checks the address stored
 * on the site (`runs.start` -> `createRun`), never a URL from the request, so the API cannot be pointed at another host either.
 *
 * These fetches never carry the site's check header (`X-Lanthari-Check`), on purpose: the proof comes first and a value exists only for a site that is
 * already verified, and a proof that a header could let past the site's bot protection would show what the owner lets in, not that they control the site.
 */

import { DOH } from "./doh.js";

export type VerifyMethod = "dns" | "meta" | "file";

export type VerifyResult = { ok: true; method: VerifyMethod } | { failure: string; ok: false };

export const DNS_LABEL = "_lanthari";
export const META_NAME = "lanthari-verify";
export const FILE_PATH = "/.well-known/lanthari.txt";

const MAX_BYTES = 256 * 1024;
const MAX_REDIRECTS = 3;

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const sameSite = (host: string, other: string): boolean => {
    const strip = (value: string): string => value.replace(/^www\./, "");

    return strip(host) === strip(other);
};

const readCapped = async (response: Response): Promise<string> => {
    const reader = response.body?.getReader();

    if (!reader) {
        return "";
    }

    const chunks: Uint8Array[] = [];
    let size = 0;

    while (size < MAX_BYTES) {
        const { done, value } = await reader.read();

        if (done) {
            break;
        }

        chunks.push(value);
        size += value.byteLength;
    }

    await reader.cancel().catch(() => undefined);

    const bytes = new Uint8Array(size);
    let offset = 0;

    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }

    return new TextDecoder().decode(bytes);
};

interface Page {
    body: string;
    contentType: string;
}

/**
 * GET `https://host/path`, following redirects inside the same site only. Returns the body of a 200, else undefined.
 *
 * The host was validated when the site was added (a public domain name, never an IP literal or an internal
 * name), and Workers `fetch` runs on Cloudflare's network, which does not reach private address ranges. The
 * response is never shown to the caller, only compared with the token.
 */
const getPage = async (fetchFn: Fetch, host: string, path: string): Promise<Page | undefined> => {
    let url = new URL(`https://${host}${path}`);

    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        const response = await fetchFn(url.toString(), { headers: { "user-agent": "LanthariVerify/1.0" }, redirect: "manual", signal: AbortSignal.timeout(8000) });

        if (response.status >= 300 && response.status < 400) {
            const location = response.headers.get("location");

            if (location === null) {
                return undefined;
            }

            const next = new URL(location, url);

            if (next.protocol !== "https:" || !sameSite(host, next.hostname)) {
                return undefined;
            }

            url = next;
            continue;
        }

        return response.status === 200 ? { body: await readCapped(response), contentType: response.headers.get("content-type") ?? "" } : undefined;
    }

    return undefined;
};

export const checkDns = async (fetchFn: Fetch, host: string, token: string): Promise<boolean> => {
    const response = await fetchFn(`${DOH}?name=${encodeURIComponent(`${DNS_LABEL}.${host}`)}&type=TXT`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(8000) });

    if (!response.ok) {
        return false;
    }

    const body = (await response.json()) as { Answer?: { data?: string; type?: number }[] };

    return (body.Answer ?? []).some((answer) => answer.type === 16 && (answer.data ?? "").replaceAll(/^"|"$/g, "").replaceAll('" "', "") === token);
};

/** The part of a document a `<meta>` proof may live in: the `<head>`, without comments, scripts, styles and templates. */
const headOf = (html: string): string => {
    const stripped = html
        .replaceAll(/<!--[\s\S]*?-->/g, "")
        .replaceAll(/<(script|style|template|noscript|textarea|title)\b[\s\S]*?<\/\1\s*>/gi, "");
    const end = stripped.search(/<\/head\s*>|<body\b/i);

    return end === -1 ? stripped : stripped.slice(0, end);
};

/**
 * The attributes of one start tag, walked in order. Names are lower-cased; a name that appears twice makes the
 * tag ambiguous, and an ambiguous tag proves nothing (browsers and parsers disagree on which one wins).
 */
export const parseAttributes = (tag: string): Map<string, string> | undefined => {
    const attributes = new Map<string, string>();
    const body = tag.replace(/^<meta\b/i, "").replace(/\/?>$/, "");
    const pattern = /\s*([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gy;
    let match = pattern.exec(body);

    while (match !== null && match[0] !== "") {
        const name = (match[1] as string).toLowerCase();

        if (attributes.has(name)) {
            return undefined;
        }

        attributes.set(name, match[2] ?? match[3] ?? match[4] ?? "");
        match = pattern.exec(body);
    }

    return attributes;
};

export const checkMeta = async (fetchFn: Fetch, host: string, token: string): Promise<boolean> => {
    const page = await getPage(fetchFn, host, "/");

    if (page === undefined || !/html/i.test(page.contentType || "text/html")) {
        return false;
    }

    for (const tag of headOf(page.body).matchAll(/<meta\b[^>]*>/gi)) {
        const attributes = parseAttributes(tag[0]);

        if (attributes?.get("name")?.toLowerCase() === META_NAME && attributes.get("content") === token) {
            return true;
        }
    }

    return false;
};

export const checkFile = async (fetchFn: Fetch, host: string, token: string): Promise<boolean> => {
    const page = await getPage(fetchFn, host, FILE_PATH);

    // Plain text only, and the whole file is the token: a page that merely mentions it proves nothing.
    return page !== undefined && /^text\/plain\b/i.test(page.contentType) && page.body.trim() === token;
};

/** Tries the three ways in turn; the first that holds the token wins. A network error in one way is not an error in the next, but is reported to `onError` so an outage is not mistaken for a missing proof. */
export const checkVerification = async (fetchFn: Fetch, host: string, token: string, onError?: (method: VerifyMethod, error: unknown) => void): Promise<VerifyResult> => {
    const ways: [VerifyMethod, (f: Fetch, h: string, t: string) => Promise<boolean>][] = [
        ["dns", checkDns],
        ["meta", checkMeta],
        ["file", checkFile],
    ];

    for (const [method, check] of ways) {
        try {
            if (await check(fetchFn, host, token)) {
                return { method, ok: true };
            }
        } catch (error) {
            // an unreachable host or resolver in this way says nothing about the others
            onError?.(method, error);
        }
    }

    return { failure: "not-found", ok: false };
};
