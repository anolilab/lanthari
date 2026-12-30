import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { pipeline, Readable } from "node:stream";
import { X509Certificate } from "node:crypto";
import type { DetailedPeerCertificate } from "node:tls";
import { TLSSocket } from "node:tls";
import { constants, createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

import registrableDomain from "@/lib/public-url/domain";
import { createHostGuard } from "@/lib/public-url/guard";
import type { AddressPolicy } from "@/lib/public-url/url";
import { checkUrl, isPublicIp, NO_ADDRESS_POLICY } from "@/lib/public-url/url";
import { signatureAlgorithmOf } from "@/lib/site-check/certificate-signature";
import { checkHeaderGrant } from "@/lib/site-check/check-header";
import {
    FREE_CHECK_PAGES,
    MAX_FREE_SITEMAP_FILES,
    MAX_FREE_SITEMAP_URLS,
    MAX_LEGAL_PAGES,
    MAX_NAVIGATION_PAGES,
    MAX_PINNED_PAGES,
    MAX_SAMPLE_PAGES,
    MAX_SITEMAP_DEPTH,
    MAX_SITEMAP_FILES,
    MAX_SITEMAP_URLS,
} from "@/lib/site-check/discover/limits";
import { createHostLedger, hostLedger } from "@/lib/site-check/host-ledger";
import type { CertificateInfo, CertificateKey, IncompleteRequest, PageResponse, PageRole, RedirectHop, TlsFacts } from "@/lib/site-check/http-types";
import { hostWithoutWwwOfUrl } from "@/lib/site-check/scan/scan";
import { isRateLimit, refusalOf } from "@/lib/site-check/scan/refusal";
import { offersHybridGroup } from "@/lib/site-check/tls-client-hello";

/**
 * The transport of the site check: one request to one address, with the limits that keep a scan from costing a site more than
 * it should. `discover/scan-site.server.ts` decides which pages to ask for.
 *
 * Security is the point of this module. The request itself resolves the host, so the address that was checked is the
 * address the socket connects to: a custom `lookup` resolves the name, refuses the host when any address is not public
 * and hands the socket only checked addresses. Resolving once to check and again to connect would leave a gap for DNS
 * rebinding. Node does not call `lookup` for IP literals, so `checkUrl` and the host guard cover those. Redirects are
 * followed by hand, at most five, with every hop checked again.
 *
 * Limits: 10 seconds per request, 2 MB per body (after decompression), one overall deadline, eight requests at a time and
 * four at a time to one host. A request that does not finish is recorded as incomplete and its checks are reported as not tested.
 *
 * A site that answers 429, or 503 with `Retry-After`, is not asked again for the rest of the check (`host-ledger.ts`), and nothing is retried: there is
 * no retry in this module. A page of the site that is such an answer, or the page of a bot challenge, is no page of the site: it is recorded as incomplete with its
 * own reason (`rate-limited`, `challenge-page`), so no rule reads its headers or its text as the site's. A start page that redirects in a circle is stopped the same way.
 */

const REQUEST_TIMEOUT_MS = 10_000;
const DEADLINE_MS = 20_000;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const CONCURRENCY = 8;
/** Requests in flight to one site (a host name with and without `www.` is one site): the politeness limit, whatever the overall concurrency. */
const CONCURRENCY_PER_HOST = 4;
/** The limits above and those of `discover/limits.ts`, for the page that tells site owners what the check does to their site. */
const FETCH_LIMITS = {
    concurrency: CONCURRENCY,
    concurrencyPerHost: CONCURRENCY_PER_HOST,
    deadlineMs: DEADLINE_MS,
    freeCheckPages: FREE_CHECK_PAGES,
    freeSitemapFiles: MAX_FREE_SITEMAP_FILES,
    freeSitemapUrls: MAX_FREE_SITEMAP_URLS,
    legalPages: MAX_LEGAL_PAGES,
    maxBodyBytes: MAX_BODY_BYTES,
    navigationPages: MAX_NAVIGATION_PAGES,
    pinnedPages: MAX_PINNED_PAGES,
    redirects: MAX_REDIRECTS,
    requestTimeoutMs: REQUEST_TIMEOUT_MS,
    samplePages: MAX_SAMPLE_PAGES,
    sitemapDepth: MAX_SITEMAP_DEPTH,
    sitemapFiles: MAX_SITEMAP_FILES,
    sitemapUrls: MAX_SITEMAP_URLS,
} as const;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/** The pages the rules judge as the site's own: an answer of one of them that is a refusal or a challenge says nothing about the site. */
const CONTENT_ROLES = new Set<PageRole>(["legal", "navigation", "pinned", "sample", "start"]);

/** The requests for the site's own root (its start page, robots.txt and the host variants): a redirect of one of them to another registrable domain is not followed. */
const STAY_ON_SITE_ROLES = new Set<PageRole>(["probe", "robots", "start"]);

/** True when the address a request was redirected to is on another registrable domain than the address it began at: `www.` and the apex, or `http` and `https`, are one site. */
const isOtherRegistrableSite = (from: string, to: string): boolean =>
    URL.canParse(from) && URL.canParse(to) && registrableDomain(new URL(from).hostname) !== registrableDomain(new URL(to).hostname);

/** The page that tells a site owner who sends these requests (the user agent links to it, the way search engines do). */
const CHECKER_URL = "https://lanthari.de/scanning-terms";

const USER_AGENT = `LanthariSiteCheck/1.0 (+${CHECKER_URL})`;

/** Sent on every request, so the one place to change them (the visit under a crawler's name, `RequestInit.visit`, replaces the user agent and leaves the check header off). The check is for German law, so it asks for German first. */
const REQUEST_HEADERS: Readonly<Record<string, string>> = {
    accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "accept-encoding": "gzip, br",
    "accept-language": "de-DE,de;q=0.9,en;q=0.5",
    "user-agent": USER_AGENT,
};
const BLOCKED_CODE = "ERR_SITE_CHECK_BLOCKED";
const CHARSET = /charset=["']?([\w-]+)/i;

interface ResolvedAddress {
    address: string;
    family: number;
}

type Resolver = (hostname: string) => Promise<ResolvedAddress[]>;

interface TransportRequest {
    /** The exact text to send, for a `POST` (the alert delivery signs these bytes, so they go out unchanged). A check never sends one. */
    body?: string | undefined;
    headers: Readonly<Record<string, string>>;
    method: "GET" | "HEAD" | "POST";
    signal: AbortSignal;
    url: URL;
}

/** One response as the network layer sees it: status, headers (lower case) and the raw, possibly compressed, bytes. */
interface TransportResponse {
    body: AsyncIterable<Uint8Array>;
    /** The certificate the server presented, when the connection is TLS. */
    certificate?: CertificateInfo | undefined;
    headers: Record<string, string>;
    status: number;
    /** The TLS protocol, for example `TLSv1.3`. */
    tls?: string | undefined;
    /** The group of the key exchange and whether this checker offers a hybrid one. */
    tlsFacts?: TlsFacts | undefined;
}

/**
 * The seam tests replace. Everything above it (guard, redirects, decompression, body cap, timeouts, deadline) is shared
 * code, so a test with a fake transport still runs the code that enforces the limits.
 */
type Transport = (request: TransportRequest) => Promise<TransportResponse>;

class BlockedAddressError extends Error {
    public readonly code = BLOCKED_CODE;

    public constructor(hostname: string) {
        super(`Refused: ${hostname} does not resolve to a public address`);
    }
}

const isBlockedError = (error: unknown): boolean =>
    error instanceof BlockedAddressError || (error instanceof Error && "code" in error && error.code === BLOCKED_CODE);

const resolveAll: Resolver = (hostname) => dnsLookup(hostname, { all: true, verbatim: true });

const DNS_CODES = new Set(["ENODATA", "ENOTFOUND"]);

/** True when the name has no address in DNS (it does not exist), as opposed to resolving to a private one or failing to answer. */
const isUnresolvable = async (resolve: Resolver, hostname: string): Promise<boolean> => {
    try {
        const addresses = await resolve(hostname.replaceAll(/^\[|\]$/g, ""));

        return addresses.length === 0;
    } catch (error) {
        return error instanceof Error && "code" in error && typeof error.code === "string" && DNS_CODES.has(error.code);
    }
};

type LookupAnswer = { addresses: ResolvedAddress[] } | { error: Error };

/** Resolves a name and keeps only checked addresses. Any non-public address refuses the whole host, unless the policy lists the host. */
const answerLookup = async (resolve: Resolver, hostname: string, family: number | string | undefined, policy: AddressPolicy): Promise<LookupAnswer> => {
    try {
        const addresses = await resolve(hostname);
        const wanted = family === 4 || family === 6 ? addresses.filter((entry) => entry.family === family) : addresses;

        if (addresses.length === 0 || wanted.length === 0 || (!policy.allowsHost(hostname) && addresses.some((entry) => !isPublicIp(entry.address)))) {
            return { error: new BlockedAddressError(hostname) };
        }

        return {
            addresses: wanted.map(({ address, family: kind }) => {
                return { address, family: kind };
            }),
        };
    } catch (error) {
        return { error: error instanceof Error ? error : new Error("lookup failed") };
    }
};

/**
 * The `lookup` the sockets use. It resolves the name, rejects when any address is not public and passes on only
 * addresses it has checked, in the single form and in the list form (`all`) that Node's connect with address
 * selection asks for. It resolves on every call, so an answer that changes between two calls is checked again.
 */
const createGuardedLookup =
    (resolve: Resolver = resolveAll, policy: AddressPolicy = NO_ADDRESS_POLICY): LookupFunction =>
    (hostname, options, callback) => {
        void (async () => {
            const answer = await answerLookup(resolve, hostname, options.family, policy);

            if ("error" in answer) {
                callback(answer.error, "", 0);

                return;
            }

            // eslint-disable-next-line unicorn/no-null -- the lookup callback takes null for "no error"
            callback(null, options.all ? answer.addresses : (answer.addresses[0]?.address ?? ""), answer.addresses[0]?.family ?? 0);
        })();
    };

const flattenHeaders = (headers: http.IncomingHttpHeaders): Record<string, string> =>
    Object.fromEntries(
        Object.entries(headers)
            .filter((entry): entry is [string, string | string[]] => entry[1] !== undefined)
            .map(([name, value]) => [name.toLowerCase(), Array.isArray(value) ? value.join(", ") : value]),
    );

/** The key and the signature algorithm of one certificate in DER form. Undefined when it cannot be parsed. */
const certificateKeyOf = (raw: Buffer): CertificateKey | undefined => {
    try {
        const { asymmetricKeyDetails, asymmetricKeyType } = new X509Certificate(raw).publicKey;
        const signature = signatureAlgorithmOf(raw);

        return {
            ...(asymmetricKeyDetails?.modulusLength !== undefined && { bits: asymmetricKeyDetails.modulusLength }),
            ...(asymmetricKeyDetails?.namedCurve !== undefined && { curve: asymmetricKeyDetails.namedCurve }),
            ...(signature !== undefined && { signature }),
            type: asymmetricKeyType ?? "",
        };
    } catch {
        return undefined;
    }
};

const MAX_CHAIN = 6;

/** The leaf and the intermediates the server sent, in order. A certificate that is its own issuer (a root) is left out unless it is the leaf. */
const chainOf = (socket: TLSSocket): CertificateKey[] | undefined => {
    const keys: CertificateKey[] = [];
    // A socket that is already closed answers null.
    let current: DetailedPeerCertificate | undefined = socket.getPeerCertificate(true) ?? undefined;
    const seen = new Set<unknown>();

    while (current !== undefined && !seen.has(current) && keys.length < MAX_CHAIN) {
        seen.add(current);

        const issuer: DetailedPeerCertificate | undefined = current.issuerCertificate;
        const isRoot: boolean = issuer === current || issuer === undefined;
        const key = certificateKeyOf(current.raw);

        if (key === undefined) {
            return undefined;
        }

        if (keys.length === 0 || !isRoot) {
            keys.push(key);
        }

        current = isRoot ? undefined : issuer;
    }

    return keys.length > 0 ? keys : undefined;
};

/** The leaf certificate of a TLS socket, with its dates as ISO instants. Undefined when the socket has none (a closed socket answers null) or a date does not parse. */
const certificateOf = (socket: TLSSocket): CertificateInfo | undefined => {
    const certificate = socket.getPeerCertificate() as ReturnType<TLSSocket["getPeerCertificate"]> | null;

    if (certificate === null) {
        return undefined;
    }

    const validFrom = Date.parse(certificate.valid_from);
    const validTo = Date.parse(certificate.valid_to);

    if (Number.isNaN(validFrom) || Number.isNaN(validTo)) {
        return undefined;
    }

    const { CN: commonName, O: organisation } = certificate.issuer;
    const issuer = [organisation, commonName].flat().find((name) => name !== undefined && name !== "") ?? "";

    const chain = chainOf(socket);

    return { ...(chain !== undefined && { chain }), issuer, validFrom: new Date(validFrom).toISOString(), validTo: new Date(validTo).toISOString() };
};

/** The key exchange group of a TLS socket. Undefined when the socket cannot say (a finite-field group has no name). */
const groupOf = (socket: TLSSocket): string | undefined => {
    const info: unknown = socket.getEphemeralKeyInfo();

    return typeof info === "object" && info !== null && "name" in info && typeof info.name === "string" && info.name !== "" ? info.name : undefined;
};

/** The transport over `node:https` and `node:http`. `lookup` is the guard; tests pass their own to reach a local server, and `trust` to accept its certificate. */
const createNodeTransport =
    (lookup: LookupFunction = createGuardedLookup(), trust?: { ca: string }): Transport =>
    ({ body, headers, method, signal, url }) =>
        new Promise((resolve, reject) => {
            const send = url.protocol === "https:" ? https.request : http.request;
            const request = send(
                url,
                {
                    agent: false,
                    // A test's own trust anchor for a local server. The service passes none, so it trusts the system's roots only.
                    ...(trust !== undefined && { ca: trust.ca }),
                    headers,
                    lookup,
                    method,
                    signal,
                },
                (response) => {
                    const { socket } = response;
                    const base = { body: response, headers: flattenHeaders(response.headers), status: response.statusCode ?? 0 };

                    if (!(socket instanceof TLSSocket)) {
                        resolve({ ...base, certificate: undefined, tls: undefined, tlsFacts: undefined });

                        return;
                    }

                    // Read now, while the handshake's socket is still open: a server that answers with `Connection: close` destroys it right after this callback,
                    // and a closed socket has no certificate to read. Only the answer of the ClientHello check is waited for.
                    let certificate: CertificateInfo | undefined;
                    let tls: string | undefined;
                    let group: string | undefined;

                    try {
                        certificate = certificateOf(socket);
                        tls = socket.getProtocol() ?? undefined;
                        group = groupOf(socket);
                    } catch {
                        // A socket that cannot be read gives no facts, which the rules take as "not judged".
                    }

                    const answer = (hybridOffered: boolean): void => {
                        resolve({ ...base, certificate, tls, tlsFacts: { ...(group !== undefined && { group }), hybridOffered } });
                    };

                    // Nothing in this chain may reject: it is detached, and an unhandled rejection ends the process.
                    offersHybridGroup().then(answer, () => {
                        answer(false);
                    });
                },
            );

            request.on("error", reject);
            request.end(body);
        });

const abortError = (signal: AbortSignal): Error => (signal.reason instanceof Error ? signal.reason : new Error("aborted"));

/** Rejects with the signal's reason as soon as it aborts, so a stuck lookup or transport cannot outlive the deadline. */
const raceAbort = async <T>(promise: Promise<T>, signal: AbortSignal): Promise<T> => {
    if (signal.aborted) {
        throw abortError(signal);
    }

    let onAbort = (): void => {};
    const aborted = new Promise<never>((_resolve, reject) => {
        onAbort = (): void => {
            reject(abortError(signal));
        };
        signal.addEventListener("abort", onAbort, { once: true });
    });

    try {
        return await Promise.race([promise, aborted]);
    } finally {
        signal.removeEventListener("abort", onAbort);
    }
};

const decoderFor = (encoding: string) => {
    switch (encoding.trim().toLowerCase()) {
        case "br": {
            return createBrotliDecompress({ finishFlush: constants.BROTLI_OPERATION_FLUSH });
        }
        case "deflate": {
            return createInflate({ finishFlush: constants.Z_SYNC_FLUSH });
        }
        case "gzip":
        case "x-gzip": {
            return createGunzip({ finishFlush: constants.Z_SYNC_FLUSH });
        }
        default: {
            return undefined;
        }
    }
};

/** How far into a document its own statement of the character set is looked for: browsers read the first 1024 bytes. */
const CHARSET_WINDOW = 1024;
const META_CHARSET = /<meta\b[^>]*charset\s*=\s*["']?\s*([\w-]+)/i;

/** The decoder of the character set the header names, else the one an HTML document states itself in its first bytes, else UTF-8. */
const textDecoderFor = (contentType: string, bytes: Buffer): TextDecoder => {
    const stated = CHARSET.exec(contentType)?.[1] ?? META_CHARSET.exec(bytes.subarray(0, CHARSET_WINDOW).toString("latin1"))?.[1];

    try {
        return new TextDecoder(stated);
    } catch {
        return new TextDecoder("utf-8");
    }
};

interface BodyRead {
    text: string;
    truncated: boolean;
}

interface BytesRead {
    bytes: Buffer;
    truncated: boolean;
}

/** Collects chunks up to `cap` bytes. Returns what it kept and whether more data was waiting. */
const collect = async (stream: AsyncIterable<unknown>, cap: number, parts: Buffer[]): Promise<boolean> => {
    let total = 0;

    for await (const chunk of stream) {
        const buffer = chunk instanceof Uint8Array ? Buffer.from(chunk) : Buffer.alloc(0);

        if (buffer.length === 0) {
            continue;
        }

        if (total + buffer.length > cap) {
            parts.push(buffer.subarray(0, cap - total));

            return true;
        }

        parts.push(buffer);
        total += buffer.length;
    }

    return false;
};

/**
 * Reads a body: decompresses it, keeps at most `cap` bytes of the decompressed text and stops reading at the cap, so a
 * large or compressed-bomb body costs a bounded amount of memory. A body that breaks off or fails to decode keeps what
 * was read and counts as truncated.
 */
const readBytes = async (chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array>, encoding: string, cap: number, signal: AbortSignal): Promise<BytesRead> => {
    const isEncoded = encoding !== "" && encoding !== "identity";
    const decoder = isEncoded ? decoderFor(encoding) : undefined;

    if (isEncoded && !decoder) {
        return { bytes: Buffer.alloc(0), truncated: true };
    }

    const source = Readable.from(chunks);
    const stream = decoder ? pipeline(source, decoder, () => {}) : source;
    const parts: Buffer[] = [];
    const finish = (isTruncated: boolean): BytesRead => {
        return { bytes: Buffer.concat(parts), truncated: isTruncated };
    };

    try {
        return finish(await raceAbort(collect(stream, cap, parts), signal));
    } catch (error) {
        if (signal.aborted || parts.length === 0) {
            throw error;
        }

        return finish(true);
    } finally {
        stream.destroy();
    }
};

const readBody = async (chunks: AsyncIterable<Uint8Array>, headers: Record<string, string>, cap: number, signal: AbortSignal): Promise<BodyRead> => {
    const { bytes, truncated } = await readBytes(chunks, headers["content-encoding"] ?? "", cap, signal);

    return { text: textDecoderFor(headers["content-type"] ?? "", bytes).decode(bytes), truncated };
};

/** The bytes of a gzip file unzipped, at most `MAX_BODY_BYTES` of them. Bytes that are not gzip give nothing. */
const gunzipBytes = async (bytes: Buffer): Promise<BytesRead> => readBytes([bytes], "gzip", MAX_BODY_BYTES, new AbortController().signal);

/** A page, and for a request made with `bytes` the body as it came (after the transport's decompression), not as text. */
type FetchedPage = PageResponse & { bytes?: Buffer | undefined };

type Outcome = { incomplete: IncompleteRequest } | { page: FetchedPage };

interface FetchOptions {
    /** Requests in flight at once. Default 8. */
    concurrency?: number;
    /** Requests in flight to one host. Default 4. */
    concurrencyPerHost?: number;
    /** The overall deadline in milliseconds. Default 20 000. */
    deadlineMs?: number;
    /** The body cap in bytes. Default 2 MB. */
    maxBodyBytes?: number;
    /** The `host:port` pairs to reach although they are not public, and only those. Default none: a redirect to any other port or host is refused as ever. */
    policy?: AddressPolicy | undefined;
    /** The per-request timeout in milliseconds. Default 10 000. */
    requestTimeoutMs?: number;
    /** Resolves host names for the guard and the sockets. Tests replace it. */
    resolve?: Resolver | undefined;
    /** The network layer. Tests replace it so they never touch the network. */
    transport?: Transport | undefined;
}

interface RequestInit {
    /** The `Accept` header to send in place of the page one: for the request that asks the start page for Markdown (`probe/ai-files.server.ts`); no other request sets it. */
    accept?: string;
    /** Keep the body as bytes in `bytes`, with an empty `body`: for a file that may be compressed itself. */
    bytes?: boolean;
    method?: "GET" | "HEAD";
    /** Follow no redirect, but read the body of the answer: for a caller that follows them itself, to count each hop. */
    noRedirect?: boolean;
    /** The site (`hostWithoutWww`) a redirect may not leave: a request for a sitemap file or a sample page follows redirects only inside it. */
    site?: string | undefined;
    /**
     * Asks, for each address a redirect leads to, whether the check may read it (a check that follows the site's robots.txt: the file of the host the address is on decides). An
     * address it refuses is not requested, and the request ends as not read (`page-not-read`). Without it the redirect is followed as ever.
     */
    isRedirectAllowed?: ((url: string) => Promise<boolean>) | undefined;
    /**
     * A public file that may be redirected to any host, as robots.txt may (RFC 9309, 2.3.1.2): the request keeps to no site and to no registrable domain. Every hop still goes
     * through the guard and the resolver, so an address that is not public is refused as ever.
     */
    isPublicFile?: boolean;
    /**
     * Ask for the first this many bytes only (`Range: bytes=0-<n-1>`) and for no compression, so that a server that honours the range sends little and a ranged body is plain bytes. The body read stops
     * at `maxBodyBytes` whatever the server sends, and the reader takes whole chunks off the network before it keeps the first bytes. For the probe of fixed paths
     * (`probe/exposed-files.server.ts`); no other request sets it.
     */
    range?: number;
    /** Read no body and follow no redirect: the status is all that is wanted. */
    statusOnly?: boolean;
    /**
     * A request of the visit under an AI crawler's name (`probe/ai-crawler-visit.server.ts`; no other request sets it): it never carries the check header, so that the site's answer says what a
     * stranger gets, and it never stops the check's ledger, however the site answers (the visit is the last step, and a refusal of it is the answer it asks for). The ledger is still read before the
     * request goes out. `userAgent` replaces the check's own for this request; without it the request is the control, which differs from the crawler's only in that.
     */
    visit?: { userAgent?: string };
}

type Limit = <T>(task: () => Promise<T>) => Promise<T>;

const createLimiter = (max: number): Limit => {
    let active = 0;
    const waiting: (() => void)[] = [];

    return async (task) => {
        if (active < max) {
            active += 1;
        } else {
            // The slot is handed over by the request that ends, so `active` never exceeds `max`.
            await new Promise<void>((resolve) => {
                waiting.push(resolve);
            });
        }

        try {
            return await task();
        } finally {
            const next = waiting.shift();

            if (next) {
                next();
            } else {
                active -= 1;
            }
        }
    };
};

/** What one request to one URL came to: a reason it did not finish, a redirect to follow, or the final response. */
type Hop =
    | { page: Pick<PageResponse, "body" | "certificate" | "headers" | "status" | "tls" | "tlsFacts" | "truncated"> & { bytes?: Buffer | undefined } }
    | { detail?: IncompleteRequest["detail"]; host?: string | undefined; reason: IncompleteRequest["reason"] }
    | { redirect: string; status: number };

const failureReason = (error: unknown, deadline: AbortSignal, timeout: AbortSignal): IncompleteRequest["reason"] => {
    if (deadline.aborted) {
        return "deadline";
    }

    if (timeout.aborted) {
        return "timeout";
    }

    return isBlockedError(error) ? "blocked" : "error";
};

const TLS_CODE = /^(?:CERT_|DEPTH_ZERO_|ERR_SSL_|ERR_TLS_|SELF_SIGNED_|UNABLE_TO_)/;
/** A socket the other side closed or broke off. */
const RESET_CODES = new Set(["ECONNRESET", "EPIPE"]);

/** What an error says about why a request failed, for the causes a link check reports: the name does not exist, the certificate is not valid, the connection was refused or broken off. */
const detailOf = (error: unknown): IncompleteRequest["detail"] => {
    const code = error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : "";

    if (DNS_CODES.has(code)) {
        return "dns";
    }

    if (code === "ECONNREFUSED") {
        return "refused";
    }

    if (RESET_CODES.has(code)) {
        return "reset";
    }

    return TLS_CODE.test(code) ? "tls" : undefined;
};

interface Fetcher {
    dispose: () => void;
    get: (url: string, role: PageRole, init?: RequestInit) => Promise<Outcome>;
}

/**
 * A fetcher bound to one deadline. `get` returns the page, or a record that the request did not finish; it never throws
 * and never returns a partial result as a complete one.
 */
const createFetcher = (options: FetchOptions = {}): Fetcher => {
    const {
        concurrency = CONCURRENCY,
        concurrencyPerHost = CONCURRENCY_PER_HOST,
        deadlineMs = DEADLINE_MS,
        maxBodyBytes = MAX_BODY_BYTES,
        requestTimeoutMs = REQUEST_TIMEOUT_MS,
    } = options;
    const resolve = options.resolve ?? resolveAll;
    const policy = options.policy ?? NO_ADDRESS_POLICY;
    // The ledger of the check this fetcher runs in, so that every fetcher of the check holds back from a site that asked for it; a fetcher outside a check keeps its own.
    const ledger = hostLedger() ?? createHostLedger();
    // The header a verified check lets its site's own address see (`check-header.ts`); none outside such a check.
    const grant = checkHeaderGrant();
    const transport = options.transport ?? createNodeTransport(createGuardedLookup(resolve));
    // Only a hop to a listed pair connects through the lookup that lets its host resolve to a private address; every other hop keeps the strict one.
    const listedTransport = options.transport ?? createNodeTransport(createGuardedLookup(resolve, policy));
    const guard = createHostGuard(resolve);
    const limit = createLimiter(concurrency);
    const hostLimits = new Map<string, Limit>();
    /** One limiter for each site, so a slow one cannot take every slot and a fast one is not asked for more than `concurrencyPerHost` at a time. `www.` and the apex are one site. */
    const limitHost = (url: string): Limit => {
        const host = URL.canParse(url) ? registrableDomain(new URL(url).hostname) : "";
        const existing = hostLimits.get(host);

        if (existing !== undefined) {
            return existing;
        }

        const created = createLimiter(concurrencyPerHost);

        hostLimits.set(host, created);

        return created;
    };
    const deadline = new AbortController();
    const timer = setTimeout(() => {
        deadline.abort(new Error("The overall deadline passed"));
    }, deadlineMs);

    /** One request: check the URL and the host, send it, and read the body of a final response. */
    const hop = async (url: string, init: RequestInit): Promise<Hop> => {
        const local = new AbortController();
        const timeout = AbortSignal.timeout(requestTimeoutMs);
        const signal = AbortSignal.any([deadline.signal, timeout, local.signal]);
        const method = init.method ?? "GET";

        try {
            const checked = checkUrl(url, policy);

            if ("error" in checked) {
                return { reason: "blocked" };
            }

            if (!policy.allows(checked.url) && !(await raceAbort(guard(checked.url.hostname), signal))) {
                // A name that does not exist is told apart from one that points to a private address: the first is a dead link, the second is none of our business.
                return { detail: (await raceAbort(isUnresolvable(resolve, checked.url.hostname), signal)) ? "dns" : undefined, reason: "blocked" };
            }

            const send = policy.allows(checked.url) ? listedTransport : transport;
            const named = init.visit?.userAgent === undefined ? REQUEST_HEADERS : { ...REQUEST_HEADERS, "user-agent": init.visit.userAgent };
            const accepting = init.accept === undefined ? named : { ...named, accept: init.accept };
            const base = init.range === undefined ? accepting : { ...accepting, "accept-encoding": "identity", range: `bytes=0-${String(init.range - 1)}` };
            // Decided for this hop's own address, so a redirect to another host goes without it and a return to the site carries it again.
            const checkHeader = init.visit === undefined ? grant?.headerFor(checked.url) : undefined;
            const headersOut = checkHeader === undefined ? base : { ...base, [checkHeader.name]: checkHeader.value };
            const response = await raceAbort(send({ headers: headersOut, method, signal, url: checked.url }), signal);
            const headers = Object.fromEntries(Object.entries(response.headers).map(([name, value]) => [name.toLowerCase(), value]));
            const { location } = headers;

            if (location !== undefined && REDIRECT_STATUSES.has(response.status) && !init.statusOnly && init.noRedirect !== true) {
                return URL.canParse(location, url) ? { redirect: new URL(location, url).href, status: response.status } : { reason: "error" };
            }

            if (method === "GET" && init.bytes === true && init.statusOnly !== true) {
                const raw = await readBytes(response.body, headers["content-encoding"] ?? "", maxBodyBytes, signal);

                return {
                    page: {
                        body: "",
                        bytes: raw.bytes,
                        certificate: response.certificate,
                        headers,
                        status: response.status,
                        tls: response.tls,
                        tlsFacts: response.tlsFacts,
                        truncated: raw.truncated,
                    },
                };
            }

            const body = method === "HEAD" || init.statusOnly ? { text: "", truncated: false } : await readBody(response.body, headers, maxBodyBytes, signal);

            return {
                page: {
                    body: body.text,
                    certificate: response.certificate,
                    headers,
                    status: response.status,
                    tls: response.tls,
                    tlsFacts: response.tlsFacts,
                    truncated: body.truncated,
                },
            };
        } catch (error) {
            return { detail: detailOf(error), reason: failureReason(error, deadline.signal, timeout) };
        } finally {
            // Releases the socket: after a redirect, after a status-only answer and after the body cap.
            local.abort();
        }
    };

    const request = async (start: string, role: PageRole, init: RequestInit): Promise<Outcome> => {
        const chain: RedirectHop[] = [];
        let current = start;

        for (let count = 0; count <= MAX_REDIRECTS; count += 1) {
            const target = current;
            // The slots are taken for each hop and given back before the next, so a redirect to another host counts against that host and no request waits on a slot while it holds another.
            // A site that asked to be left alone, or whose start page loops, is not asked again, which includes the requests that were already waiting for a slot.
            // eslint-disable-next-line no-await-in-loop -- a redirect is followed only after the previous answer is checked
            const result = await limitHost(target)(async () =>
                limit(async (): Promise<Hop> => {
                    if (deadline.signal.aborted) {
                        return { reason: "deadline" };
                    }

                    const stopped = ledger.stopped(target);

                    return stopped === undefined ? hop(target, init) : { host: ledger.leadsTo(target), reason: stopped };
                }),
            );

            if ("reason" in result) {
                return {
                    incomplete: {
                        ...(result.detail !== undefined && { detail: result.detail }),
                        ...(result.host !== undefined && { host: result.host }),
                        reason: result.reason,
                        role,
                        url: start,
                    },
                };
            }

            if ("page" in result) {
                const page = { ...result.page, chain, finalUrl: current, role, url: start };

                if (isRateLimit(page) && init.visit === undefined) {
                    ledger.stop(current, "rate-limited");
                }

                // A page of the site that is a refusal or a challenge is no page of the site: no rule reads its headers or its text.
                const refusal = CONTENT_ROLES.has(role) ? refusalOf(page) : undefined;

                return refusal === undefined ? { page } : { incomplete: { reason: refusal, role, url: start } };
            }

            // A request that must stay on the site does not follow a redirect that leaves it.
            if (init.isPublicFile !== true && init.site !== undefined && hostWithoutWwwOfUrl(result.redirect) !== init.site) {
                return { incomplete: { reason: "blocked", role, url: start } };
            }

            // The site's own address does not lead to another site (a sign-in page of a service, a moved domain): what is there is not this site's, so it is not asked for, and no rule judges it.
            if (
                init.isPublicFile !== true &&
                STAY_ON_SITE_ROLES.has(role) &&
                isOtherRegistrableSite(start, result.redirect) &&
                !("error" in checkUrl(result.redirect, policy))
            ) {
                const { hostname } = new URL(result.redirect);

                if (role === "start") {
                    ledger.stop(start, "other-site", hostname);
                }

                return { incomplete: { host: hostname, reason: "other-site", role, url: start } };
            }

            // A check that follows robots.txt reads no address the file of its own host closes, however it is reached: this one is not asked for.
            // eslint-disable-next-line no-await-in-loop -- the file of the target's host is read before the target is asked for
            if (init.isRedirectAllowed !== undefined && !(await init.isRedirectAllowed(result.redirect))) {
                return { incomplete: { reason: "page-not-read", role, url: start } };
            }

            chain.push({ status: result.status, url: current });
            current = result.redirect;
        }

        // A start page that redirects in a circle is a site no check can read: the rest of the check does not ask it again.
        if (role === "start") {
            ledger.stop(start, "redirects");
        }

        return { incomplete: { reason: "redirects", role, url: start } };
    };

    const get = (url: string, role: PageRole, init: RequestInit = {}): Promise<Outcome> => request(url, role, init);

    return {
        dispose: (): void => {
            clearTimeout(timer);
        },
        get,
    };
};

export type { SampleProfile, ScanProfile } from "@/lib/site-check/discover/scan-site.server";
export { FULL_SCAN, scanSite } from "@/lib/site-check/discover/scan-site.server";
export type { Fetcher, FetchOptions, Outcome, RequestInit, Resolver, Transport, TransportRequest, TransportResponse };
export {
    certificateKeyOf,
    CHECKER_URL,
    createFetcher,
    createGuardedLookup,
    createNodeTransport,
    FETCH_LIMITS,
    gunzipBytes,
    isBlockedError,
    readBody,
    REDIRECT_STATUSES,
    REQUEST_HEADERS,
    USER_AGENT,
};
