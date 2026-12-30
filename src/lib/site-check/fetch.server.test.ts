import { createServer } from "node:http";
import { gzipSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { PAGE_SELECTION_SCAN } from "@/lib/site-check/a11y/select-pages";
import type { Resolver, Transport, TransportRequest, TransportResponse } from "@/lib/site-check/fetch.server";
import { createFetcher, createGuardedLookup, createNodeTransport, FULL_SCAN, readBody, REQUEST_HEADERS, scanSite } from "@/lib/site-check/fetch.server";
import { hostLedger, withHostLedger } from "@/lib/site-check/host-ledger";
import { buildReport } from "@/lib/site-check/report/model";
import httpRules from "@/lib/site-check/rules/registry";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { runSearchAndTechnicalChecks, searchAndTechnicalRules } from "@/lib/site-check/summary.server";

/** No test here touches the network: a fake transport answers, and a table stands in for DNS. */

const PLAIN = "http:";
const ABORTED = /abort/i;
const PUBLIC_ADDRESS = /public address/;
const PUBLIC = "93.184.216.34";
const PRIVATE = "10.0.0.5";

const resolveTable =
    (table: Record<string, string> = {}): Resolver =>
    async (hostname) => {
        const address = table[hostname] ?? PUBLIC;

        return [{ address, family: address.includes(":") ? 6 : 4 }];
    };

interface LookupOptions {
    all?: boolean;
}

interface Route {
    body?: Buffer | string;
    chunks?: AsyncIterable<Uint8Array>;
    /** Never answers, until the request is aborted. */
    hang?: boolean;
    /** Answers the headers, then never sends the body. */
    hangBody?: boolean;
    headers?: Record<string, string>;
    status?: number;
}

const untilAbort = (signal: AbortSignal): Promise<never> =>
    new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => {
            reject(signal.reason instanceof Error ? signal.reason : new Error("aborted"));
        });
    });

const once = async function* once(data: Buffer | string): AsyncGenerator<Uint8Array> {
    yield Buffer.from(data);
};

const stalled = async function* stalled(signal: AbortSignal): AsyncGenerator<Uint8Array> {
    await untilAbort(signal);
    yield new Uint8Array();
};

interface Fake {
    calls: string[];
    inFlight: { max: number };
    transport: Transport;
}

const fakeTransport = (routes: Record<string, Route> | ((request: TransportRequest) => Route | undefined)): Fake => {
    const calls: string[] = [];
    const inFlight = { current: 0, max: 0 };
    const transport: Transport = async (request) => {
        calls.push(`${request.method} ${request.url.href}`);
        inFlight.current += 1;
        inFlight.max = Math.max(inFlight.max, inFlight.current);

        try {
            const route = typeof routes === "function" ? routes(request) : (routes[request.url.href] ?? routes[`${request.method} ${request.url.href}`]);

            if (route?.hang) {
                return await untilAbort(request.signal);
            }

            await new Promise<void>((resolve) => {
                setTimeout(resolve, 1);
            });

            const response: TransportResponse = {
                body: route?.chunks ?? (route?.hangBody ? stalled(request.signal) : once(route?.body ?? "")),
                headers: route?.headers ?? {},
                status: route?.status ?? (route ? 200 : 404),
            };

            return response;
        } finally {
            inFlight.current -= 1;
        }
    };

    return { calls, inFlight, transport };
};

const redirect = (to: string, status = 301): Route => {
    return { headers: { location: to }, status };
};

describe("createGuardedLookup", () => {
    const run = (lookup: ReturnType<typeof createGuardedLookup>, host: string, options: LookupOptions) =>
        new Promise<{ address: unknown; error: Error | null }>((resolve) => {
            lookup(host, options, (error, address) => {
                resolve({ address, error });
            });
        });

    const errorOf = async (lookup: ReturnType<typeof createGuardedLookup>, host: string, options: LookupOptions): Promise<Error | null> => {
        const result = await run(lookup, host, options);

        return result.error;
    };

    it("hands the socket a checked address, in the single and in the list form", async () => {
        const lookup = createGuardedLookup(resolveTable());

        await expect(run(lookup, "example.test", {})).resolves.toMatchObject({ address: PUBLIC, error: null });
        await expect(run(lookup, "example.test", { all: true })).resolves.toMatchObject({ address: [{ address: PUBLIC, family: 4 }], error: null });
    });

    it("refuses a host that resolves to a private address, in both forms", async () => {
        const lookup = createGuardedLookup(resolveTable({ "intranet.example.test": PRIVATE }));

        await expect(errorOf(lookup, "intranet.example.test", {})).resolves.toBeInstanceOf(Error);
        await expect(errorOf(lookup, "intranet.example.test", { all: true })).resolves.toBeInstanceOf(Error);
    });

    it("refuses a host with one private address among public ones", async () => {
        const lookup = createGuardedLookup(async () => [
            { address: PUBLIC, family: 4 },
            { address: "127.0.0.1", family: 4 },
        ]);

        await expect(errorOf(lookup, "mixed.example.test", { all: true })).resolves.toBeInstanceOf(Error);
    });

    it("resolves again on every call, so a rebinding answer is refused at connect time", async () => {
        let calls = 0;
        const lookup = createGuardedLookup(async () => {
            calls += 1;

            return [{ address: calls === 1 ? PUBLIC : PRIVATE, family: 4 }];
        });

        await expect(errorOf(lookup, "rebind.example.test", {})).resolves.toBeNull();
        await expect(errorOf(lookup, "rebind.example.test", {})).resolves.toBeInstanceOf(Error);
        expect(calls).toBe(2);
    });

    it("refuses a host that resolves to nothing", async () => {
        const lookup = createGuardedLookup(async () => []);

        await expect(errorOf(lookup, "empty.example.test", {})).resolves.toBeInstanceOf(Error);
    });
});

describe("the fetcher refuses private addresses", () => {
    it("refuses a host that resolves to a private address without opening a connection", async () => {
        const fake = fakeTransport({});
        const fetcher = createFetcher({ resolve: resolveTable({ "intranet.example.test": PRIVATE }), transport: fake.transport });
        const outcome = await fetcher.get("https://intranet.example.test/", "start");

        fetcher.dispose();

        expect(outcome).toStrictEqual({ incomplete: { reason: "blocked", role: "start", url: "https://intranet.example.test/" } });
        expect(fake.calls).toStrictEqual([]);
    });

    it.each(["http://127.0.0.1/", "http://[::1]/", "http://10.1.2.3/admin", "https://internal.corp/"])("refuses a redirect to %s", async (target) => {
        const fake = fakeTransport({ "https://example.test/": redirect(target) });
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });
        const outcome = await fetcher.get("https://example.test/", "start");

        fetcher.dispose();

        expect(outcome).toStrictEqual({ incomplete: { reason: "blocked", role: "start", url: "https://example.test/" } });
        expect(fake.calls).toStrictEqual(["GET https://example.test/"]);
    });

    it("refuses a redirect to a host name that resolves to a private address", async () => {
        const fake = fakeTransport({ "https://example.test/": redirect("https://rebound.example.test/secret") });
        const fetcher = createFetcher({ resolve: resolveTable({ "rebound.example.test": PRIVATE }), transport: fake.transport });
        const outcome = await fetcher.get("https://example.test/", "start");

        fetcher.dispose();

        expect(outcome).toMatchObject({ incomplete: { reason: "blocked" } });
        expect(fake.calls).toStrictEqual(["GET https://example.test/"]);
    });

    it("refuses a redirect to another port", async () => {
        const fake = fakeTransport({ "https://example.test/": redirect("https://example.test:8443/") });
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });

        await expect(fetcher.get("https://example.test/", "start")).resolves.toMatchObject({ incomplete: { reason: "blocked" } });

        fetcher.dispose();
    });
});

describe("redirects", () => {
    it("follows redirects by hand and records the chain", async () => {
        const fake = fakeTransport({
            [`${PLAIN}//example.test/`]: redirect("https://example.test/"),
            "https://example.test/": redirect("https://www.example.test/", 302),
            "https://www.example.test/": { body: "<p>ok</p>", headers: { "Content-Type": "text/html" } },
        });
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });
        const outcome = await fetcher.get(`${PLAIN}//example.test/`, "probe");

        fetcher.dispose();

        expect(outcome).toMatchObject({
            page: {
                body: "<p>ok</p>",
                chain: [
                    { status: 301, url: `${PLAIN}//example.test/` },
                    { status: 302, url: "https://example.test/" },
                ],
                finalUrl: "https://www.example.test/",
                headers: { "content-type": "text/html" },
                status: 200,
                url: `${PLAIN}//example.test/`,
            },
        });
    });

    it("stops after five redirects", async () => {
        const fake = fakeTransport(({ url }) => redirect(`https://example.test/${String(Number(url.pathname.slice(1) || 0) + 1)}`));
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });
        const outcome = await fetcher.get("https://example.test/", "start");

        fetcher.dispose();

        expect(outcome).toMatchObject({ incomplete: { reason: "redirects" } });
        expect(fake.calls).toHaveLength(6);
    });

    it("does not follow a redirect when only the status is wanted", async () => {
        const fake = fakeTransport({ "https://example.test/old": redirect("https://example.test/new") });
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });
        const outcome = await fetcher.get("https://example.test/old", "sitemap-url", { method: "HEAD", statusOnly: true });

        fetcher.dispose();

        expect(outcome).toMatchObject({
            page: { body: "", finalUrl: "https://example.test/old", headers: { location: "https://example.test/new" }, status: 301 },
        });
        expect(fake.calls).toStrictEqual(["HEAD https://example.test/old"]);
    });
});

describe("an address that leads to another site", () => {
    const SIGN_IN = "https://signin.other.test/login?token=SECRET-TOKEN&redirect_url=%2F";

    it("does not follow a redirect of the start page to another registrable domain, names the host, and leaves the token of the address out", async () => {
        const fake = fakeTransport({ "https://example.test/": redirect(SIGN_IN, 302) });
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });
        const outcome = await fetcher.get("https://example.test/", "start");

        fetcher.dispose();

        expect(outcome).toStrictEqual({ incomplete: { host: "signin.other.test", reason: "other-site", role: "start", url: "https://example.test/" } });
        expect(JSON.stringify(outcome)).not.toContain("SECRET-TOKEN");
        expect(fake.calls).toStrictEqual(["GET https://example.test/"]);
    });

    it.each([
        ["from the apex to www", "https://example.test/", "https://www.example.test/"],
        ["from www to the apex", "https://www.example.test/", "https://example.test/"],
        ["from http to https", `${PLAIN}//example.test/`, "https://example.test/"],
        ["to a subdomain", "https://example.test/", "https://app.example.test/"],
        ["to a subdomain of a two-part suffix", "https://example.co.uk/", "https://www.example.co.uk/"],
    ])("still follows a redirect %s: one site", async (_name, from, to) => {
        const fake = fakeTransport({ [from]: redirect(to), [to]: { body: "<p>ok</p>", headers: { "content-type": "text/html" } } });
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });
        const outcome = await fetcher.get(from, "start");

        fetcher.dispose();

        expect(outcome).toMatchObject({ page: { finalUrl: to, status: 200 } });
    });

    it("stops the same way for robots.txt and the host variants, which are the site's own address too", async () => {
        const fake = fakeTransport(() => redirect(SIGN_IN, 302));
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });
        const robots = await fetcher.get("https://example.test/robots.txt", "robots");
        const probe = await fetcher.get(`${PLAIN}//example.test/`, "probe");

        fetcher.dispose();

        expect(robots).toMatchObject({ incomplete: { host: "signin.other.test", reason: "other-site", role: "robots" } });
        expect(probe).toMatchObject({ incomplete: { reason: "other-site", role: "probe" } });
        expect(fake.calls.every((call) => !call.includes("other.test"))).toBe(true);
    });

    it("does not stop a link check, which follows an external address to wherever it leads", async () => {
        const fake = fakeTransport({ "https://example.test/out": redirect("https://other.test/in"), "https://other.test/in": { body: "x" } });
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });
        const outcome = await fetcher.get("https://example.test/out", "link");

        fetcher.dispose();

        expect(outcome).toMatchObject({ page: { finalUrl: "https://other.test/in", status: 200 } });
    });

    it("tells the check's ledger, so a later request to the site is turned away without a request, with the host", async () => {
        const fake = fakeTransport({ "https://example.test/": redirect(SIGN_IN, 302) });

        await withHostLedger(async () => {
            const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });

            await fetcher.get("https://example.test/", "start");

            const later = await fetcher.get("https://www.example.test/impressum", "legal");

            fetcher.dispose();

            expect(later).toStrictEqual({
                incomplete: { host: "signin.other.test", reason: "other-site", role: "legal", url: "https://www.example.test/impressum" },
            });
            expect(hostLedger()?.browserStopped("https://example.test/")).toBe("other-site");
        });
        expect(fake.calls).toStrictEqual(["GET https://example.test/"]);
    });

    it("reads nothing of the other site in a whole scan, and gives the start page as not read", async () => {
        const fake = fakeTransport(() => redirect(SIGN_IN, 302));
        const scan = await scanSite("https://example.test", { resolve: resolveTable(), transport: fake.transport }, { ...FULL_SCAN, sample: { budget: 5 } });

        expect(fake.calls.every((call) => call.includes("example.test/") && !call.includes("other.test"))).toBe(true);
        expect(scan.pages).toStrictEqual([]);
        expect(scan.incomplete?.find((entry) => entry.role === "start")).toMatchObject({ host: "signin.other.test", reason: "other-site" });
        expect(scan.robots).toStrictEqual({ kind: "other-site" });
    });
});

describe("request headers", () => {
    const GERMAN_FIRST = "de-DE,de;q=0.9,en;q=0.5";

    it("asks for German first on the start page, on every redirect hop and on a HEAD request", async () => {
        const seen: { acceptLanguage: string | undefined; call: string }[] = [];
        const fake = fakeTransport((request) => {
            seen.push({ acceptLanguage: request.headers["accept-language"], call: `${request.method} ${request.url.href}` });

            return request.url.href === "https://example.test/" ? redirect("https://www.example.test/") : { body: "<p>ok</p>" };
        });
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });

        await fetcher.get("https://example.test/", "start");
        await fetcher.get("https://www.example.test/status", "sitemap-url", { method: "HEAD", statusOnly: true });
        fetcher.dispose();

        expect(seen.map((entry) => entry.call)).toStrictEqual([
            "GET https://example.test/",
            "GET https://www.example.test/",
            "HEAD https://www.example.test/status",
        ]);
        expect(seen.map((entry) => entry.acceptLanguage)).toStrictEqual([GERMAN_FIRST, GERMAN_FIRST, GERMAN_FIRST]);
    });
});

describe("limits", () => {
    it("cuts a 3 MB body at 2 MB and stops reading", async () => {
        const chunk = Buffer.alloc(64 * 1024, "a");
        let sent = 0;
        const chunks = (async function* generate() {
            for (let index = 0; index < 48; index += 1) {
                sent += 1;
                yield chunk;
            }
        })();
        const fake = fakeTransport({ "https://example.test/": { chunks } });
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });
        const outcome = await fetcher.get("https://example.test/", "start");

        fetcher.dispose();

        expect(outcome).toMatchObject({ page: { truncated: true } });
        expect("page" in outcome ? outcome.page.body.length : -1).toBe(2 * 1024 * 1024);
        expect(sent).toBeLessThan(48);
    });

    it("does not mark a body that fits exactly as truncated", async () => {
        const fake = fakeTransport({ "https://example.test/": { body: "a".repeat(100) } });
        const fetcher = createFetcher({ maxBodyBytes: 100, resolve: resolveTable(), transport: fake.transport });
        const outcome = await fetcher.get("https://example.test/", "start");

        fetcher.dispose();

        expect(outcome).toMatchObject({ page: { truncated: false } });
    });

    it("caps the decompressed size of a compressed body", async () => {
        const bomb = gzipSync(Buffer.alloc(40 * 1024 * 1024, "a"));
        const fake = fakeTransport({ "https://example.test/": { body: bomb, headers: { "content-encoding": "gzip" } } });
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });
        const outcome = await fetcher.get("https://example.test/", "start");

        fetcher.dispose();

        expect(outcome).toMatchObject({ page: { truncated: true } });
        expect("page" in outcome ? outcome.page.body.length : -1).toBe(2 * 1024 * 1024);
    });

    it.each([
        ["the header", "text/html; charset=iso-8859-1", ""],
        ["the document, when the header names none", "text/html", '<meta http-equiv="Content-Type" content="text/html; charset=iso-8859-1">'],
        ["the header, when both name one", "text/html; charset=iso-8859-1", '<meta charset="utf-8">'],
    ])("decodes a page in the character set of %s", async (_name, contentType, meta) => {
        const fake = fakeTransport({ "https://example.test/": { body: Buffer.from(`${meta}<p>Aufsichtsbehörde</p>`, "latin1"), headers: { "content-type": contentType } } });
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });

        await expect(fetcher.get("https://example.test/", "start")).resolves.toMatchObject({ page: { body: `${meta}<p>Aufsichtsbehörde</p>` } });
        fetcher.dispose();
    });

    it("decompresses a small compressed body", async () => {
        const fake = fakeTransport({ "https://example.test/": { body: gzipSync("<p>klein</p>"), headers: { "content-encoding": "gzip" } } });
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });

        await expect(fetcher.get("https://example.test/", "start")).resolves.toMatchObject({ page: { body: "<p>klein</p>", truncated: false } });

        fetcher.dispose();
    });

    it("gives up on a request after the per-request timeout", async () => {
        const fake = fakeTransport({ "https://example.test/": { hang: true } });
        const fetcher = createFetcher({ requestTimeoutMs: 30, resolve: resolveTable(), transport: fake.transport });
        const outcome = await fetcher.get("https://example.test/", "start");

        fetcher.dispose();

        expect(outcome).toStrictEqual({ incomplete: { reason: "timeout", role: "start", url: "https://example.test/" } });
    });

    it("times out a body that never arrives", async () => {
        const fake = fakeTransport({ "https://example.test/": { hangBody: true } });
        const fetcher = createFetcher({ requestTimeoutMs: 30, resolve: resolveTable(), transport: fake.transport });

        await expect(fetcher.get("https://example.test/", "start")).resolves.toMatchObject({ incomplete: { reason: "timeout" } });

        fetcher.dispose();
    });

    it("keeps to the overall deadline and starts nothing after it", async () => {
        const fake = fakeTransport({ "https://example.test/fast": { body: "x" }, "https://example.test/slow": { hang: true } });
        const fetcher = createFetcher({ deadlineMs: 40, requestTimeoutMs: 5000, resolve: resolveTable(), transport: fake.transport });
        const started = Date.now();
        const slow = await fetcher.get("https://example.test/slow", "start");

        expect(Date.now() - started).toBeLessThan(1000);
        expect(slow).toStrictEqual({ incomplete: { reason: "deadline", role: "start", url: "https://example.test/slow" } });

        const late = await fetcher.get("https://example.test/fast", "robots");

        fetcher.dispose();

        expect(late).toStrictEqual({ incomplete: { reason: "deadline", role: "robots", url: "https://example.test/fast" } });
        expect(fake.calls).toStrictEqual(["GET https://example.test/slow"]);
    });

    it("runs at most four requests at once to one host", async () => {
        const fake = fakeTransport(() => {
            return { body: "x" };
        });
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });
        const outcomes = await Promise.all(Array.from({ length: 12 }, (_value, index) => fetcher.get(`https://example.test/${String(index)}`, "navigation")));

        fetcher.dispose();

        expect(outcomes.every((outcome) => "page" in outcome)).toBe(true);
        expect(fake.inFlight.max).toBe(4);
    });

    it("runs at most eight requests at once in all, and four to each host", async () => {
        const fake = fakeTransport(() => {
            return { body: "x" };
        });
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });
        // Three sites: a host name with and without `www.`, or two names under one domain, count as one site.
        const hosts = ["a.test", "b.test", "c.test"];
        const outcomes = await Promise.all(
            Array.from({ length: 36 }, (_value, index) => fetcher.get(`https://${hosts[index % 3] ?? ""}/${String(index)}`, "navigation")),
        );

        fetcher.dispose();

        expect(outcomes.every((outcome) => "page" in outcome)).toBe(true);
        expect(fake.inFlight.max).toBe(8);
    });

    it("reads a body as bytes when asked, without decoding it as text", async () => {
        const fake = fakeTransport({ "https://example.test/file.xml.gz": { body: gzipSync("<urlset/>"), headers: { "content-type": "application/gzip" } } });
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });
        const outcome = await fetcher.get("https://example.test/file.xml.gz", "sitemap", { bytes: true });

        fetcher.dispose();

        expect("page" in outcome && outcome.page.body).toBe("");
        expect("page" in outcome && outcome.page.bytes?.[0]).toBe(0x1f);
    });

    it("records a failing request as incomplete, not as a page", async () => {
        const failing: Transport = async () => {
            throw new Error("ECONNRESET");
        };
        const fetcher = createFetcher({ resolve: resolveTable(), transport: failing });

        await expect(fetcher.get("https://example.test/", "start")).resolves.toStrictEqual({
            incomplete: { reason: "error", role: "start", url: "https://example.test/" },
        });

        fetcher.dispose();
    });
});

const sitemap = (...paths: string[]): string =>
    `<?xml version="1.0"?><urlset>${paths.map((path) => `<url><loc>https://example.test${path}</loc></url>`).join("")}</urlset>`;

const homepage = (links: string[]): string =>
    `<html><body><header><nav>${links.map((link) => `<a href="${link}">x</a>`).join("")}</nav></header><p>Start</p></body></html>`;

describe("the page set", () => {
    it("reads the pinned pages as content, once each, and never off the site", async () => {
        const html = { headers: { "content-type": "text/html" } };
        const fake = fakeTransport({
            "https://example.test/": { body: homepage(["/a"]), ...html },
            "https://example.test/a": { body: "<h1>A</h1>", ...html },
            "https://example.test/preise?plan=pro": { body: "<h1>Preise</h1>", ...html },
        });
        const scan = await scanSite(
            "https://example.test",
            { resolve: resolveTable(), transport: fake.transport },
            { ...FULL_SCAN, pinned: ["/preise?plan=pro", "/a", "/preise?plan=pro", "//other.test/x", "https://other.test/y", "relative"] },
        );

        expect(scan.pages.filter((page) => page.role === "pinned").map((page) => page.finalUrl)).toStrictEqual(["https://example.test/preise?plan=pro"]);
        expect(fake.calls.filter((call) => call.endsWith("/a"))).toHaveLength(1);
        expect(fake.calls.some((call) => call.includes("other.test"))).toBe(false);
    });

    it("reads the default sitemap when robots.txt names only sitemaps on another host", async () => {
        const fake = fakeTransport({
            "https://example.test/": { body: homepage([]), headers: { "content-type": "text/html" } },
            "https://example.test/robots.txt": { body: "Sitemap: https://cdn.other.test/sitemap.xml\n", headers: { "content-type": "text/plain" } },
            "https://example.test/sitemap.xml": { body: sitemap("/", "/a") },
        });
        const scan = await scanSite("https://example.test", { resolve: resolveTable(), transport: fake.transport });

        expect(scan.sitemapUrls).toStrictEqual(["https://example.test/", "https://example.test/a"]);
        expect(fake.calls.some((call) => call.includes("cdn.other.test"))).toBe(false);
    });

    it("looks for the default sitemap on the host the start page ended on", async () => {
        const fake = fakeTransport({
            "https://example.test/": redirect("https://www.example.test/"),
            "https://www.example.test/": { body: homepage([]), headers: { "content-type": "text/html" } },
            "https://www.example.test/sitemap.xml": {
                body: '<?xml version="1.0"?><urlset><url><loc>https://www.example.test/b</loc></url></urlset>',
            },
        });
        const scan = await scanSite("https://example.test", { resolve: resolveTable(), transport: fake.transport });

        expect(scan.sitemapUrls).toStrictEqual(["https://www.example.test/b"]);
    });

    it("reads the start page, robots.txt, the sitemaps it names, the navigation and a status sample", async () => {
        const fake = fakeTransport({
            "HEAD https://example.test/gone": { status: 404 },
            "HEAD https://example.test/moved": redirect("https://example.test/new"),
            "https://example.test/": { body: homepage(["/a", "/b", "/#top", "mailto:x@example.test"]), headers: { "content-type": "text/html" } },
            "https://example.test/a": { body: "<h1>A</h1>", headers: { "content-type": "text/html" } },
            "https://example.test/b": { body: "<h1>B</h1>", headers: { "content-type": "text/html" } },
            "https://example.test/pages.xml": { body: sitemap("/", "/a", "/gone", "/moved") },
            "https://example.test/robots.txt": { body: "User-agent: *\nSitemap: https://example.test/sitemap_index.xml\n" },
            "https://example.test/sitemap_index.xml": {
                body: "<sitemapindex><sitemap><loc>https://example.test/pages.xml</loc></sitemap></sitemapindex>",
            },
        });
        const scan = await scanSite("https://example.test", { resolve: resolveTable(), transport: fake.transport });
        const byRole = (role: string) => scan.pages.filter((entry) => entry.role === role).map((entry) => entry.url);

        expect(byRole("start")).toStrictEqual(["https://example.test/"]);
        expect(byRole("robots")).toStrictEqual(["https://example.test/robots.txt"]);
        expect(byRole("sitemap")).toHaveLength(2);
        expect(byRole("sitemap")).toStrictEqual(expect.arrayContaining(["https://example.test/pages.xml", "https://example.test/sitemap_index.xml"]));
        expect(byRole("navigation")).toHaveLength(2);
        expect(byRole("navigation")).toStrictEqual(expect.arrayContaining(["https://example.test/a", "https://example.test/b"]));
        expect(byRole("sitemap-url")).toHaveLength(2);
        expect(byRole("sitemap-url")).toStrictEqual(expect.arrayContaining(["https://example.test/gone", "https://example.test/moved"]));
        expect(scan.pages.find((entry) => entry.url.endsWith("/moved"))).toMatchObject({ status: 301 });
        expect(scan.sitemapUrls).toStrictEqual(["https://example.test/", "https://example.test/a", "https://example.test/gone", "https://example.test/moved"]);
        expect(scan.incomplete).toStrictEqual([]);
        expect(scan.pages.some((entry) => entry.url.startsWith("http://"))).toBe(true);
        expect(scan.pages.some((entry) => entry.url === "https://www.example.test/")).toBe(true);
    });

    describe("a scan with the page selection profile", () => {
        const routes = {
            "HEAD https://example.test/gone": { status: 404 },
            "https://example.test/": {
                body: '<html><head><meta name="generator" content="WordPress 6.8"></head><body><nav><a href="/a">x</a></nav></body></html>',
                headers: { "content-type": "text/html" },
            },
            "https://example.test/a": { body: "<h1>A</h1>", headers: { "content-type": "text/html" } },
            "https://example.test/sitemap.xml": { body: sitemap("/", "/a", "/gone") },
        };

        /** A request only the full scan makes: a host probe (plain HTTP or the `www.` variant), a status check or the user list. */
        const isExtraRequest = (call: string): boolean => {
            const [method = "", href = ""] = call.split(" ", 2);
            const url = new URL(href);

            return method === "HEAD" || url.protocol === "http:" || url.hostname.startsWith("www.") || url.pathname.includes("wp-json");
        };

        it("makes fewer requests: no host probes, no sitemap status checks and no WordPress user list", async () => {
            const full = fakeTransport(routes);
            const lean = fakeTransport(routes);

            await scanSite("https://example.test", { resolve: resolveTable(), transport: full.transport }, FULL_SCAN);
            const scan = await scanSite("https://example.test", { resolve: resolveTable(), transport: lean.transport }, PAGE_SELECTION_SCAN);

            expect(full.calls.filter((call) => isExtraRequest(call))).toHaveLength(4);
            expect(lean.calls.length).toBeLessThan(full.calls.length);
            expect(lean.calls.filter((call) => isExtraRequest(call))).toStrictEqual([]);
            expect(new Set(scan.pages.map((page) => page.role))).toStrictEqual(new Set(["navigation", "robots", "sitemap", "start"]));
            expect(scan.sitemapUrls).toStrictEqual(["https://example.test/", "https://example.test/a", "https://example.test/gone"]);
        });
    });

    it("reads the accessibility statement with the page selection profile even when the other legal pages fill the cap", async () => {
        const links = ["impressum", "datenschutz", "agb", "widerruf", "versand", "barrierefreiheit"].map((path) => `<a href="/${path}">${path}</a>`).join("");
        const routes = {
            "https://example.test/": { body: `<html><body><footer>${links}</footer></body></html>`, headers: { "content-type": "text/html" } },
        };
        const full = fakeTransport(routes);
        const lean = fakeTransport(routes);

        await scanSite("https://example.test", { resolve: resolveTable(), transport: full.transport }, FULL_SCAN);
        await scanSite("https://example.test", { resolve: resolveTable(), transport: lean.transport }, PAGE_SELECTION_SCAN);

        expect(full.calls).not.toContain("GET https://example.test/barrierefreiheit");
        expect(lean.calls).toContain("GET https://example.test/barrierefreiheit");
        expect(lean.calls).not.toContain("GET https://example.test/impressum");
    });

    it("marks the sitemap as cut when a sitemap file was truncated at the size limit", async () => {
        const fake = fakeTransport({
            "https://example.test/": { body: "<p>x</p>" },
            "https://example.test/robots.txt": { status: 404 },
            "https://example.test/sitemap.xml": { body: sitemap("/a", "/b") },
        });
        const scan = await scanSite("https://example.test", { maxBodyBytes: 100, resolve: resolveTable(), transport: fake.transport });

        expect(scan.sitemapTruncated).toBe(true);
    });

    it("falls back to /sitemap.xml when robots.txt names none", async () => {
        const fake = fakeTransport({
            "https://example.test/": { body: "<p>x</p>", headers: { "content-type": "text/html" } },
            "https://example.test/robots.txt": { body: "User-agent: *\nDisallow:\n" },
            "https://example.test/sitemap.xml": { body: sitemap("/x") },
        });
        const scan = await scanSite("https://example.test", { resolve: resolveTable(), transport: fake.transport });

        expect(scan.sitemapUrls).toStrictEqual(["https://example.test/x"]);
    });

    it("asks with GET when the server does not support HEAD", async () => {
        const fake = fakeTransport({
            "GET https://example.test/p": { status: 200 },
            "HEAD https://example.test/p": { status: 405 },
            "https://example.test/": { body: "<p>x</p>" },
            "https://example.test/robots.txt": { status: 404 },
            "https://example.test/sitemap.xml": { body: sitemap("/p") },
        });
        const scan = await scanSite("https://example.test", { resolve: resolveTable(), transport: fake.transport });

        expect(fake.calls).toContain("GET https://example.test/p");
        expect(scan.pages.find((entry) => entry.url.endsWith("/p"))).toMatchObject({ role: "sitemap-url", status: 200 });
    });

    it("keeps to the caps of a check above the free one: 50 sitemap files, 10,000 sitemap URLs, 8 navigation pages, 20 status checks", async () => {
        const children = Array.from({ length: 60 }, (_value, index) => `<sitemap><loc>https://example.test/s${String(index)}.xml</loc></sitemap>`);
        const fake = fakeTransport(({ url }) => {
            if (url.pathname === "/") {
                return { body: homepage(Array.from({ length: 12 }, (_value, index) => `/n${String(index)}`)) };
            }

            if (url.pathname === "/robots.txt") {
                return { body: "Sitemap: https://example.test/index.xml" };
            }

            if (url.pathname === "/index.xml") {
                return { body: `<sitemapindex>${children.join("")}</sitemapindex>` };
            }

            if (url.pathname.endsWith(".xml")) {
                const file = url.pathname.slice(1, -4);

                return { body: sitemap(...Array.from({ length: 300 }, (_value, index) => `/${file}/p${String(index)}`)) };
            }

            return { body: "<h1>x</h1>" };
        });
        const scan = await scanSite("https://example.test", { resolve: resolveTable(), transport: fake.transport }, { ...FULL_SCAN, sample: { budget: 21 } });
        const count = (role: string) => scan.pages.filter((entry) => entry.role === role).length;

        expect(count("sitemap")).toBeLessThanOrEqual(50);
        expect(count("sitemap")).toBeGreaterThan(30);
        expect(scan.sitemapUrls).toHaveLength(10_000);
        expect(scan.sitemapTruncated).toBe(true);
        expect(scan.inventory?.truncated).toBe(true);
        expect(count("navigation")).toBe(8);
        expect(count("sitemap-url")).toBe(20);
    });

    it("carries the robots.txt decision of the site the start page landed on out on the scan, for the link check", async () => {
        const answers = (body: string | undefined, status = 200) =>
            fakeTransport(({ url }) => (url.pathname === "/robots.txt" ? { body: body ?? "", status } : { body: homepage([]) }));
        const read = async (transport: ReturnType<typeof answers>["transport"], origin = "https://example.test") =>
            (await scanSite(origin, { resolve: resolveTable(), transport }, { ...FULL_SCAN, sample: { budget: 1 } })).robots;

        expect(await read(answers("User-agent: *\nDisallow: /privat").transport)).toStrictEqual({ body: "User-agent: *\nDisallow: /privat", kind: "rules" });
        expect(await read(answers(undefined, 404).transport)).toStrictEqual({ kind: "open" });
        expect(await read(answers(undefined, 503).transport)).toStrictEqual({ kind: "closed" });
    });

    it("takes the robots.txt of the host the start page landed on after a redirect to the other spelling, not the one that was asked for", async () => {
        const fake = fakeTransport(({ url }) => {
            if (url.href === "https://example.test/") {
                return redirect("https://www.example.test/", 301);
            }

            return url.pathname === "/robots.txt"
                ? { body: url.hostname === "www.example.test" ? "User-agent: *\nDisallow: /www-only" : "User-agent: *\nDisallow: /apex-only" }
                : { body: homepage([]) };
        });
        const scan = await scanSite("https://example.test", { resolve: resolveTable(), transport: fake.transport }, { ...FULL_SCAN, sample: { budget: 1 } });

        expect(scan.robots).toStrictEqual({ body: "User-agent: *\nDisallow: /www-only", kind: "rules" });
    });

    it("says the robots.txt of another site was not read when the start page lands there", async () => {
        const fake = fakeTransport(({ url }) => (url.href === "https://example.test/" ? redirect("https://other.test/", 301) : { body: homepage([]) }));
        const scan = await scanSite("https://example.test", { resolve: resolveTable(), transport: fake.transport }, { ...FULL_SCAN, sample: { budget: 1 } });

        expect(scan.robots).toStrictEqual({ kind: "other-site" });
    });

    it("stops at 50 sitemap files when each holds few addresses, in a check above the free one", async () => {
        const children = Array.from({ length: 60 }, (_value, index) => `<sitemap><loc>https://example.test/s${String(index)}.xml</loc></sitemap>`);
        const fake = fakeTransport(({ url }) => {
            if (url.pathname === "/robots.txt") {
                return { body: "Sitemap: https://example.test/index.xml" };
            }

            if (url.pathname === "/index.xml") {
                return { body: `<sitemapindex>${children.join("")}</sitemapindex>` };
            }

            return url.pathname.endsWith(".xml") ? { body: sitemap(`/${url.pathname.slice(1, -4)}/a`) } : { body: homepage([]) };
        });
        const scan = await scanSite("https://example.test", { resolve: resolveTable(), transport: fake.transport }, { ...FULL_SCAN, sample: { budget: 21 } });

        expect(scan.pages.filter((entry) => entry.role === "sitemap")).toHaveLength(50);
        expect(scan.sitemapUrls).toHaveLength(49);
        expect(scan.sitemapTruncated).toBe(true);
    });

    it("records what did not finish before the deadline as incomplete", async () => {
        const fake = fakeTransport(({ url }) => (url.href === "https://example.test/" ? { body: homepage(["/a"]) } : { hang: true }));
        const scan = await scanSite("https://example.test", { deadlineMs: 80, requestTimeoutMs: 5000, resolve: resolveTable(), transport: fake.transport });

        expect(scan.pages.map((entry) => entry.role)).toStrictEqual(["start"]);
        expect(scan.incomplete?.length).toBeGreaterThan(0);
        expect(scan.incomplete?.every((entry) => entry.reason === "deadline")).toBe(true);
        expect(scan.incomplete?.map((entry) => entry.role)).toContain("robots");
        expect(scan.incomplete?.map((entry) => entry.role)).toContain("sitemap");
    });

    it("reports a start page that resolves to a private address as not tested", async () => {
        const fake = fakeTransport({});
        const result = await runSearchAndTechnicalChecks("https://intranet.example.test", {
            resolve: resolveTable({ "intranet.example.test": PRIVATE }),
            transport: fake.transport,
        });

        expect(fake.calls).toStrictEqual([]);
        expect(result.findings).toStrictEqual([]);
    });
});

describe("the legal pages", () => {
    const footer = (links: [string, string][]): string =>
        `<html><body><header><nav><a href="/a">x</a></nav></header><footer>${links.map(([href, text]) => `<a href="${href}">${text}</a>`).join("")}</footer></body></html>`;
    const html = { "content-type": "text/html" };

    it("reads the pages the start page links as imprint and privacy policy, with the role legal, through the same fetcher", async () => {
        const fake = fakeTransport({
            "https://example.test/": {
                body: footer([
                    ["/impressum", "Impressum"],
                    ["/datenschutz", "Datenschutzerklärung"],
                    ["https://other.test/agb", "AGB"],
                ]),
                headers: html,
            },
            "https://example.test/a": { body: "<h1>A</h1>", headers: html },
            "https://example.test/datenschutz": { body: "<h1>Datenschutz</h1>", headers: html },
            "https://example.test/impressum": { body: "<h1>Impressum</h1>", headers: html },
        });
        const scan = await scanSite("https://example.test", { resolve: resolveTable(), transport: fake.transport });
        const legal = scan.pages.filter((entry) => entry.role === "legal");

        expect(legal.map((entry) => entry.url)).toStrictEqual(expect.arrayContaining(["https://example.test/impressum", "https://example.test/datenschutz"]));
        expect(legal).toHaveLength(2);
        expect(fake.calls.some((call) => call.includes("other.test"))).toBe(false);
    });

    it("does not read a page twice when the navigation brought it in", async () => {
        const fake = fakeTransport({
            "https://example.test/": {
                body: `<html><body><header><nav><a href="/impressum">Impressum</a></nav></header><footer><a href="/impressum">Impressum</a></footer></body></html>`,
                headers: html,
            },
            "https://example.test/impressum": { body: "<h1>Impressum</h1>", headers: html },
        });
        const scan = await scanSite("https://example.test", { resolve: resolveTable(), transport: fake.transport });

        expect(fake.calls.filter((call) => call === "GET https://example.test/impressum")).toHaveLength(1);
        expect(scan.pages.filter((entry) => entry.role === "legal")).toStrictEqual([]);
        expect(scan.pages.find((entry) => entry.url.endsWith("/impressum"))?.role).toBe("navigation");
    });

    it("counts the start page in the cap of six pages", async () => {
        const fake = fakeTransport(({ url }) =>
            url.pathname === "/"
                ? {
                      body: footer([
                          ["/impressum", "Impressum"],
                          ["/datenschutz", "Datenschutz"],
                          ["/agb", "AGB"],
                          ["/widerruf", "Widerruf"],
                          ["/versand", "Versand"],
                          ["/barrierefreiheit", "Barrierefreiheit"],
                      ]),
                      headers: html,
                  }
                : { body: "<h1>x</h1>", headers: html },
        );
        const scan = await scanSite("https://example.test", { resolve: resolveTable(), transport: fake.transport });
        const legal = scan.pages.filter((entry) => entry.role === "legal").map((entry) => new URL(entry.url).pathname);

        expect(new Set(legal)).toStrictEqual(new Set(["/agb", "/datenschutz", "/impressum", "/versand", "/widerruf"]));
        expect(legal).toHaveLength(5);
    });

    it("records a legal page that did not finish as incomplete with the role legal, and keeps a 404 as a page", async () => {
        const fake = fakeTransport(({ url }) => {
            if (url.pathname === "/") {
                return {
                    body: footer([
                        ["/impressum", "Impressum"],
                        ["/datenschutz", "Datenschutz"],
                    ]),
                    headers: html,
                };
            }

            if (url.pathname === "/impressum") {
                return { hang: true };
            }

            return url.pathname === "/datenschutz" ? { status: 404 } : { body: "<h1>x</h1>", headers: html };
        });
        const scan = await scanSite("https://example.test", { requestTimeoutMs: 50, resolve: resolveTable(), transport: fake.transport });

        expect(scan.incomplete).toContainEqual({ reason: "timeout", role: "legal", url: "https://example.test/impressum" });
        expect(scan.pages.find((entry) => entry.url.endsWith("/datenschutz"))).toMatchObject({ role: "legal", status: 404 });
    });

    it("reads no legal page when the start page did not answer", async () => {
        const fake = fakeTransport({ "https://example.test/": { status: 500 } });
        const scan = await scanSite("https://example.test", { resolve: resolveTable(), transport: fake.transport });

        expect(scan.pages.filter((entry) => entry.role === "legal")).toStrictEqual([]);
    });

    it("refuses a legal link whose host resolves to a private address", async () => {
        const fake = fakeTransport({
            "https://example.test/": { body: footer([["https://www.example.test/impressum", "Impressum"]]), headers: html },
        });
        const scan = await scanSite("https://example.test", { resolve: resolveTable({ "www.example.test": PRIVATE }), transport: fake.transport });

        expect(fake.calls.filter((call) => call.includes("www.example.test/impressum"))).toStrictEqual([]);
        expect(scan.pages.filter((entry) => entry.role === "legal")).toStrictEqual([]);
        expect(scan.incomplete).toContainEqual({ reason: "blocked", role: "legal", url: "https://www.example.test/impressum" });
    });
});

describe("the node transport", () => {
    const withServer = async (handler: Parameters<typeof createServer>[1], run: (url: URL) => Promise<void>): Promise<void> => {
        const server = createServer(handler);

        await new Promise<void>((resolve) => {
            server.listen(0, "127.0.0.1", resolve);
        });

        try {
            const address = server.address();

            await run(new URL(`${PLAIN}//example.test:${String(address !== null && typeof address === "object" ? address.port : 0)}/`));
        } finally {
            server.closeAllConnections();
            await new Promise((resolve) => {
                server.close(resolve);
            });
        }
    };

    // The guarded lookup would refuse 127.0.0.1, so these tests reach the local server through a plain lookup.
    const toLocal = ((_host, _options, callback) => {
        callback(null, [{ address: "127.0.0.1", family: 4 }]);
    }) as Parameters<typeof createNodeTransport>[0];

    it("returns status, lower-case headers and the raw body, and does not follow redirects", async () => {
        await withServer(
            (request, response) => {
                if (request.url === "/moved") {
                    response.writeHead(301, { Location: "/" }).end();

                    return;
                }

                response.writeHead(200, { "Content-Encoding": "gzip", "Content-Type": "text/html", "X-Test": "yes" }).end(gzipSync("<p>hallo</p>"));
            },
            async (url) => {
                const transport = createNodeTransport(toLocal);
                const ok = await transport({ headers: REQUEST_HEADERS, method: "GET", signal: AbortSignal.timeout(2000), url });
                const moved = await transport({ headers: REQUEST_HEADERS, method: "GET", signal: AbortSignal.timeout(2000), url: new URL("/moved", url) });

                expect(ok).toMatchObject({ headers: { "content-type": "text/html", "x-test": "yes" }, status: 200 });
                expect(moved).toMatchObject({ headers: { location: "/" }, status: 301 });

                const decoded = await readBody(ok.body, ok.headers, 1024, AbortSignal.timeout(2000));

                expect(decoded).toStrictEqual({ text: "<p>hallo</p>", truncated: false });
            },
        );
    });

    it("fails with ECONNRESET when the server closes the socket, and ECONNREFUSED when nobody listens on the port, the codes the fetcher reports as reset and refused", async () => {
        await withServer(
            (request) => {
                request.socket.destroy();
            },
            async (url) => {
                const transport = createNodeTransport(toLocal);

                await expect(transport({ headers: REQUEST_HEADERS, method: "HEAD", signal: AbortSignal.timeout(2000), url })).rejects.toMatchObject({
                    code: "ECONNRESET",
                });
            },
        );

        const free = await new Promise<number>((resolve) => {
            const probe = createServer();

            probe.listen(0, "127.0.0.1", () => {
                const { port } = probe.address() as { port: number };

                probe.close(() => {
                    resolve(port);
                });
            });
        });

        await expect(
            createNodeTransport(toLocal)({
                headers: REQUEST_HEADERS,
                method: "HEAD",
                signal: AbortSignal.timeout(2000),
                url: new URL(`http://127.0.0.1:${String(free)}/`),
            }),
        ).rejects.toMatchObject({ code: "ECONNREFUSED" });
    });

    it("aborts a request that the server never answers", async () => {
        await withServer(
            () => {},
            async (url) => {
                const transport = createNodeTransport(toLocal);

                await expect(transport({ headers: REQUEST_HEADERS, method: "GET", signal: AbortSignal.timeout(50), url })).rejects.toThrow(ABORTED);
            },
        );
    });

    it("refuses a private address through the default guard", async () => {
        const transport = createNodeTransport(createGuardedLookup(resolveTable({ "intranet.example.test": PRIVATE })));

        await expect(
            transport({ headers: REQUEST_HEADERS, method: "GET", signal: AbortSignal.timeout(2000), url: new URL("https://intranet.example.test/") }),
        ).rejects.toThrow(PUBLIC_ADDRESS);
    });

    it("puts the headers it is given on the wire, German first", async () => {
        let received: string | undefined;

        await withServer(
            (request, response) => {
                received = request.headers["accept-language"];
                response.writeHead(200).end();
            },
            async (url) => {
                await createNodeTransport(toLocal)({ headers: REQUEST_HEADERS, method: "GET", signal: AbortSignal.timeout(2000), url });

                expect(received).toBe("de-DE,de;q=0.9,en;q=0.5");
            },
        );
    });
});

describe("runSearchAndTechnicalChecks", () => {
    const html = (body: string): Route => {
        return { body, headers: { "content-type": "text/html; charset=utf-8" } };
    };
    const SAMPLE_HEAD = '<title>Muster GmbH</title><meta name="description" content="Kurz.">';

    const site = (overrides: Record<string, Route> = {}): Record<string, Route> => {
        return {
            "HEAD https://example.test/gone": { status: 404 },
            "https://example.test/": html(
                `<!doctype html><html lang="de"><head>${SAMPLE_HEAD}<link rel="canonical" href="https://example.test/"></head><body><nav><a href="/kontakt">Kontakt</a></nav><h1>Start</h1><p>Lorem ipsum</p></body></html>`,
            ),
            "https://example.test/kontakt": html(`<!doctype html><html lang="de"><head><title>Kontakt</title></head><body><h1>Kontakt</h1></body></html>`),
            "https://example.test/robots.txt": {
                body: "User-agent: *\nSitemap: https://example.test/sitemap.xml\n",
                headers: { "content-type": "text/plain" },
            },
            "https://example.test/sitemap.xml": { body: sitemap("/", "/gone") },
            ...overrides,
        };
    };

    it("turns a synthetic site into findings, and keeps what could not be tested apart", async () => {
        const fake = fakeTransport(site());
        const result = await runSearchAndTechnicalChecks("https://example.test", { resolve: resolveTable(), transport: fake.transport });
        const ids = result.findings.map((finding) => finding.ruleId);

        expect(ids).toStrictEqual(
            expect.arrayContaining([
                "seo-sitemap-broken-urls",
                "seo-nav-page-not-in-sitemap",
                "seo-placeholder-content",
                "seo-meta-description-missing",
                "technical-security-headers-missing",
            ]),
        );
        expect(ids).toContain("seo-robots-sitemap-ok");
        expect(result.findings.every((finding) => finding.state !== "not-tested" && finding.state !== "not-applicable")).toBe(true);
        expect(result.notTested.map((finding) => finding.ruleId)).toStrictEqual(expect.arrayContaining(["technical-wordpress-users-public"]));
        expect(result.notTested.every((finding) => finding.state === "not-tested" || finding.state === "not-applicable")).toBe(true);
    });

    it("asks for the favicon and for an address that does not exist, and reports a soft 404 and a missing favicon", async () => {
        const fake = fakeTransport(site({ "https://example.test/pruefung-seite-nicht-vorhanden": html("<h1>Willkommen</h1>") }));
        const result = await runSearchAndTechnicalChecks("https://example.test", { resolve: resolveTable(), transport: fake.transport });
        const ids = result.findings.map((finding) => finding.ruleId);

        expect(fake.calls).toStrictEqual(
            expect.arrayContaining(["GET https://example.test/favicon.ico", "GET https://example.test/pruefung-seite-nicht-vorhanden"]),
        );
        expect(ids).toStrictEqual(expect.arrayContaining(["seo-not-found-status", "seo-favicon-missing"]));

        // The probe is not a page of the site: no other rule judges it, and it is neither read nor judged in the page list.
        const probe = "https://example.test/pruefung-seite-nicht-vorhanden";
        const aboutProbe = result.findings.filter((finding) => finding.page === probe || Object.values(finding.values).includes(probe));

        expect(aboutProbe.map((finding) => finding.ruleId)).toStrictEqual(["seo-not-found-status"]);
    });

    it("does not ask for /favicon.ico when the start page names an icon, and stays silent for a 404 answer", async () => {
        const start = html(
            `<!doctype html><html lang="de"><head>${SAMPLE_HEAD}<link rel="icon" href="/icon.svg"></head><body><nav><a href="/kontakt">Kontakt</a></nav><h1>Start</h1><p>Lorem ipsum</p></body></html>`,
        );
        const fake = fakeTransport(site({ "https://example.test/": start }));
        const result = await runSearchAndTechnicalChecks("https://example.test", { resolve: resolveTable(), transport: fake.transport });
        const ids = result.findings.map((finding) => finding.ruleId);

        expect(fake.calls).not.toContain("GET https://example.test/favicon.ico");
        expect(ids).not.toContain("seo-favicon-missing");
        expect(ids).not.toContain("seo-not-found-status");
    });

    it("never returns page text beyond identifiers, counts, measured values and one short quote", async () => {
        const secret = "VERTRAULICHER-SATZ-AUS-DER-SEITE";
        const fake = fakeTransport(site({ "https://example.test/kontakt": html(`<title>Kontakt</title><h1>Kontakt</h1><p>${secret}</p>`) }));
        const result = await runSearchAndTechnicalChecks("https://example.test", { resolve: resolveTable(), transport: fake.transport });

        expect(JSON.stringify(result)).not.toContain(secret);
        expect(Object.values(result.findings.flatMap((finding) => Object.values(finding.values))).every((value) => String(value).length <= 200)).toBe(true);
    });

    it("reports everything as not tested when the deadline passes, and nothing as clean", async () => {
        const fake = fakeTransport({ "https://example.test/": { hang: true }, "https://example.test/robots.txt": { hang: true } });
        const result = await runSearchAndTechnicalChecks("https://example.test", {
            deadlineMs: 60,
            requestTimeoutMs: 5000,
            resolve: resolveTable(),
            transport: fake.transport,
        });

        expect(result.findings).toStrictEqual([]);
        expect(result.notTested.length).toBeGreaterThan(5);
        expect(result.notTested.every((finding) => finding.state === "not-tested" || finding.state === "not-applicable")).toBe(true);
        expect(result.notTested.some((finding) => finding.ruleId === "seo-sitemap-broken-urls" && finding.state === "not-tested")).toBe(true);
    });

    it("reports a start page cut at 2 MB as not tested for what it could not show", async () => {
        const chunk = Buffer.alloc(64 * 1024, "a");
        const chunks = (async function* generate() {
            yield Buffer.from("<html lang='de'><head><title>Gross</title></head><body><h1>x</h1>");

            for (let index = 0; index < 60; index += 1) {
                yield chunk;
            }
        })();
        const fake = fakeTransport(site({ "https://example.test/": { chunks, headers: { "content-type": "text/html" } } }));
        const result = await runSearchAndTechnicalChecks("https://example.test", { resolve: resolveTable(), transport: fake.transport });

        expect(result.findings.map((finding) => finding.ruleId)).not.toContain("seo-meta-description-missing");
        expect(result.notTested.map((finding) => finding.ruleId)).toContain("seo-meta-description-missing");
    });

    it("says whether the start page answered, which site it was and how many pages answered", async () => {
        const answered = await runSearchAndTechnicalChecks("https://example.test", { resolve: resolveTable(), transport: fakeTransport(site()).transport });

        expect(answered.startLoaded).toBe(true);
        expect(answered.site).toBe("example.test");
        expect(answered.pagesChecked).toBeGreaterThan(2);

        const silent = fakeTransport({ "https://example.test/": { hang: true }, "https://example.test/robots.txt": { hang: true } });
        const missing = await runSearchAndTechnicalChecks("https://example.test", {
            deadlineMs: 60,
            requestTimeoutMs: 5000,
            resolve: resolveTable(),
            transport: silent.transport,
        });

        expect(missing.startLoaded).toBe(false);
        expect(missing.site).toBe("example.test");
    });

    it.each(["de", "en"] as const)("feeds a report model in %s with every finding and every result that did not run", async (locale) => {
        const result = await runSearchAndTechnicalChecks("https://example.test", { resolve: resolveTable(), transport: fakeTransport(site()).transport });
        const model = buildReport([...result.findings, ...result.notTested], {
            locale,
            pagesChecked: result.pagesChecked,
            rules: httpRules,
            scannedOn: "2026-11-27",
            site: result.site,
        });

        expect(model.counts.total).toBeGreaterThan(0);
        expect(model.notTested).toHaveLength(result.notTested.length);
        expect(model.steps.length).toBeGreaterThan(0);
    });
});

describe("why a request did not finish, for the link check", () => {
    const failing =
        (error: Error): Transport =>
        async () => {
            throw error;
        };
    const coded = (code: string): Error => Object.assign(new Error(code), { code });
    const outcome = async (url: string, options: Parameters<typeof createFetcher>[0]) => {
        const fetcher = createFetcher(options);

        try {
            return await fetcher.get(url, "link", { statusOnly: true });
        } finally {
            fetcher.dispose();
        }
    };

    it("says a name that does not exist is a DNS failure, and a name behind a private address is only blocked", async () => {
        const gone: Resolver = async () => {
            throw coded("ENOTFOUND");
        };

        await expect(outcome("https://gone.test/", { resolve: gone, transport: failing(new Error("unused")) })).resolves.toStrictEqual({
            incomplete: { detail: "dns", reason: "blocked", role: "link", url: "https://gone.test/" },
        });
        await expect(
            outcome("https://intranet.test/", { resolve: resolveTable({ "intranet.test": PRIVATE }), transport: failing(new Error("unused")) }),
        ).resolves.toStrictEqual({
            incomplete: { reason: "blocked", role: "link", url: "https://intranet.test/" },
        });
    });

    it("says a certificate that is not valid is a TLS failure, and any other error has no detail", async () => {
        await expect(outcome("https://expired.test/", { resolve: resolveTable(), transport: failing(coded("CERT_HAS_EXPIRED")) })).resolves.toMatchObject({
            incomplete: { detail: "tls", reason: "error" },
        });
        await expect(outcome("https://odd.test/", { resolve: resolveTable(), transport: failing(coded("EHOSTUNREACH")) })).resolves.toStrictEqual({
            incomplete: { reason: "error", role: "link", url: "https://odd.test/" },
        });
    });

    it("says a refused, a reset and a broken-off connection are that, whatever the socket reports", async () => {
        await expect(outcome("https://refused.test/", { resolve: resolveTable(), transport: failing(coded("ECONNREFUSED")) })).resolves.toMatchObject({
            incomplete: { detail: "refused", reason: "error" },
        });
        await expect(outcome("https://reset.test/", { resolve: resolveTable(), transport: failing(coded("ECONNRESET")) })).resolves.toMatchObject({
            incomplete: { detail: "reset", reason: "error" },
        });
        await expect(outcome("https://pipe.test/", { resolve: resolveTable(), transport: failing(coded("EPIPE")) })).resolves.toMatchObject({
            incomplete: { detail: "reset", reason: "error" },
        });
    });
});

describe("a site that asks to be left alone", () => {
    const limited: Route = { body: "<title>Zu viele Anfragen</title>", headers: { "content-type": "text/html", "retry-after": "120" }, status: 429 };

    it("reads a 429 on the start page as a request that was refused, not as a page", async () => {
        const fake = fakeTransport({ "https://example.test/": limited });
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });
        const outcome = await fetcher.get("https://example.test/", "start");

        fetcher.dispose();

        expect(outcome).toStrictEqual({ incomplete: { reason: "rate-limited", role: "start", url: "https://example.test/" } });
    });

    it("reads a 503 with Retry-After on the start page the same way, and a 503 without it as the page it is", async () => {
        const fake = fakeTransport(({ url }) => (url.hostname === "busy.test" ? { headers: { "retry-after": "30" }, status: 503 } : { status: 503 }));
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });

        await expect(fetcher.get("https://busy.test/", "start")).resolves.toMatchObject({ incomplete: { reason: "rate-limited" } });
        await expect(fetcher.get("https://down.test/", "start")).resolves.toMatchObject({ page: { status: 503 } });

        fetcher.dispose();
    });

    it("asks the host for nothing more once it said so, not within the same check and not through a redirect or the other spelling", async () => {
        const fake = fakeTransport(({ url }) => (url.pathname === "/" ? limited : { body: "<p>ok</p>", headers: { "content-type": "text/html" } }));
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });

        await fetcher.get("https://example.test/", "start");

        const later = await Promise.all([
            fetcher.get("https://example.test/robots.txt", "robots"),
            fetcher.get("https://www.example.test/seite", "sample"),
            fetcher.get("http://example.test/", "probe"),
        ]);

        fetcher.dispose();

        expect(later.every((entry) => "incomplete" in entry && entry.incomplete.reason === "rate-limited")).toBe(true);
        expect(fake.calls).toHaveLength(1);
    });

    it("keeps asking a host that did not say so", async () => {
        const fake = fakeTransport(({ url }) => (url.hostname === "slow.test" ? limited : { body: "<p>ok</p>", headers: { "content-type": "text/html" } }));
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });

        await fetcher.get("https://slow.test/", "start");
        await expect(fetcher.get("https://example.test/seite", "sample")).resolves.toMatchObject({ page: { status: 200 } });

        fetcher.dispose();
    });

    it("stops the host for every fetcher of the check, not only the one that was told", async () => {
        const fake = fakeTransport({ "https://example.test/": limited, "https://example.test/robots.txt": { body: "User-agent: *\nAllow: /\n" } });

        await withHostLedger(async () => {
            const first = createFetcher({ resolve: resolveTable(), transport: fake.transport });
            const second = createFetcher({ resolve: resolveTable(), transport: fake.transport });

            await first.get("https://example.test/", "start");
            await expect(second.get("https://example.test/robots.txt", "robots")).resolves.toMatchObject({ incomplete: { reason: "rate-limited" } });

            first.dispose();
            second.dispose();
        });

        expect(fake.calls).toHaveLength(1);
    });

    it("stops a whole scan at the start page's 429: no page after the first requests it makes together, and no page of the site read", async () => {
        const fake = fakeTransport({ "https://example.test/": limited });
        const scan = await scanSite("https://example.test", { resolve: resolveTable(), transport: fake.transport });

        // The start page, robots.txt and the two host probes go out together; nothing is asked after the answer.
        expect(fake.calls.map((call) => new URL(call.split(" ")[1] ?? "").pathname).sort()).toStrictEqual(["/", "/", "/", "/robots.txt"]);
        expect(scan.pages.filter((page) => page.role === "start")).toStrictEqual([]);
        expect(scan.incomplete?.find((entry) => entry.role === "start")).toMatchObject({ reason: "rate-limited" });
    });

    it("asks nothing at all of a site the check's ledger already holds back", async () => {
        const fake = fakeTransport({});

        const scan = await withHostLedger(async () => {
            hostLedger()?.stop("https://example.test/", "rate-limited");

            return scanSite("https://example.test", { resolve: resolveTable(), transport: fake.transport });
        });

        expect(fake.calls).toStrictEqual([]);
        expect(scan.pages).toStrictEqual([]);
        expect(scan.incomplete?.find((entry) => entry.role === "start")).toMatchObject({ reason: "rate-limited" });
    });

    it("asks a start page that redirects in a circle no more than the redirect limit, and nothing after it", async () => {
        const fake = fakeTransport(({ url }) => redirect(url.pathname === "/" ? "https://example.test/weiter" : "https://example.test/"));
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });

        await expect(fetcher.get("https://example.test/", "start")).resolves.toMatchObject({ incomplete: { reason: "redirects" } });
        await expect(fetcher.get("https://example.test/robots.txt", "robots")).resolves.toMatchObject({ incomplete: { reason: "redirects" } });

        fetcher.dispose();

        expect(fake.calls).toHaveLength(6);
    });

    it("does not stop for a redirect loop of a page that is not the start page", async () => {
        const fake = fakeTransport(({ url }) =>
            url.pathname === "/"
                ? { body: "<p>ok</p>", headers: { "content-type": "text/html" } }
                : redirect(`https://example.test/${url.pathname === "/a" ? "b" : "a"}`),
        );
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });

        await expect(fetcher.get("https://example.test/a", "sample")).resolves.toMatchObject({ incomplete: { reason: "redirects" } });
        await expect(fetcher.get("https://example.test/", "start")).resolves.toMatchObject({ page: { status: 200 } });

        fetcher.dispose();
    });
});

describe("a start page that is a refusal or a challenge", () => {
    it("is not a page of the site: a bot challenge on the start page is reported as such, and its headers are nobody's", async () => {
        const fake = fakeTransport({
            "https://example.test/": {
                body: "<!doctype html><title>Just a moment...</title><p>Checking your browser.</p>",
                headers: { "cf-mitigated": "challenge", "content-type": "text/html" },
                status: 403,
            },
        });
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });
        const outcome = await fetcher.get("https://example.test/", "start");

        fetcher.dispose();

        expect(outcome).toStrictEqual({ incomplete: { reason: "challenge-page", role: "start", url: "https://example.test/" } });
    });

    it("does not stop asking the host for a challenge: it asked for no pause", async () => {
        const fake = fakeTransport(({ url }) =>
            url.pathname === "/"
                ? { body: "<title>Just a moment...</title>", headers: { "cf-mitigated": "challenge", "content-type": "text/html" }, status: 403 }
                : { body: "<p>ok</p>", headers: { "content-type": "text/html" } },
        );
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });

        await fetcher.get("https://example.test/", "start");
        await expect(fetcher.get("https://example.test/seite", "sample")).resolves.toMatchObject({ page: { status: 200 } });

        fetcher.dispose();
    });

    it("keeps a page the check was told to read from taking the start page's place: no rule judges the challenge of a pinned page, or the 429 of a navigation page", async () => {
        const challenge = "<!doctype html><title>Just a moment...</title><p>Checking your browser.</p>";
        const fake = fakeTransport(({ url }) => {
            if (url.pathname === "/") {
                return { body: challenge, headers: { "cf-mitigated": "challenge", "content-type": "text/html" }, status: 403 };
            }

            return url.pathname === "/kontakt" ? { body: challenge, headers: { "content-type": "text/html" } } : undefined;
        });
        const scan = await scanSite("https://example.test", { resolve: resolveTable(), transport: fake.transport }, { ...FULL_SCAN, pinned: ["/kontakt"] });
        const results = runRules(searchAndTechnicalRules, scan);

        expect(scan.pages.filter((page) => ["pinned", "start"].includes(page.role ?? ""))).toStrictEqual([]);
        expect(
            scan.incomplete
                ?.filter((entry) => entry.reason === "challenge-page")
                .map((entry) => entry.role)
                .sort(),
        ).toStrictEqual(["pinned", "start"]);
        expect(results.filter((result) => result.state === "found")).toStrictEqual([]);
    });

    it("leaves an ordinary start page, with an ordinary title, exactly as it was", async () => {
        const fake = fakeTransport({
            "https://example.test/": {
                body: "<!doctype html><title>Willkommen</title><p>Hallo</p>",
                headers: { "content-type": "text/html", "x-frame-options": "DENY" },
            },
        });
        const fetcher = createFetcher({ resolve: resolveTable(), transport: fake.transport });

        await expect(fetcher.get("https://example.test/", "start")).resolves.toMatchObject({ page: { headers: { "x-frame-options": "DENY" }, status: 200 } });

        fetcher.dispose();
    });
});
