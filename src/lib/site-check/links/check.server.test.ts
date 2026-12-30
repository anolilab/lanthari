/* eslint-disable unicorn/prefer-https -- one test writes a link over plain http on purpose */
import { describe, expect, it } from "vitest";

import type { KnownLink, LinkRotation, ScanRobots } from "@/lib/site-check/http-types";
import { checkLinks } from "@/lib/site-check/links/check.server";
import type { Answer } from "@/lib/site-check/links/fixtures";
import { errorWith, fakeTransport, html, ORIGIN, resolver, siteLinking, sorted } from "@/lib/site-check/links/fixtures";
import { pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";

const OTHER = "https://elsewhere.test";

const checked = async (hrefs: string[], answers: Record<string, Answer>, table: Record<string, string> = {}) => {
    const fake = fakeTransport((request) => answers[request.url.href] ?? answers[`${request.method} ${request.url.href}`]);
    const result = await checkLinks(siteLinking(hrefs), { fetch: { resolve: resolver(table), transport: fake.transport } });

    return { ...fake, result };
};

const brokenOf = (result: Awaited<ReturnType<typeof checkLinks>>) =>
    result?.pages.flatMap((page) => page.broken.map((link) => [link.url, link.problem, link.status ?? null, link.isInternal])) ?? [];

describe("the link check: what counts as broken", () => {
    it("reports 404, 410 and 5xx, on the site and on another one", async () => {
        const { result } = await checked(["/gone", "/removed", "/broken", `${OTHER}/a`, `${OTHER}/b`, "/fine"], {
            [`${ORIGIN}/broken`]: { status: 503 },
            [`${ORIGIN}/gone`]: { status: 404 },
            [`${ORIGIN}/removed`]: { status: 410 },
            [`${OTHER}/a`]: { status: 404 },
            [`${OTHER}/b`]: { status: 500 },
        });

        expect(brokenOf(result)).toStrictEqual([
            [`${ORIGIN}/gone`, "status", 404, true],
            [`${ORIGIN}/removed`, "status", 410, true],
            [`${ORIGIN}/broken`, "status", 503, true],
            [`${OTHER}/a`, "status", 404, false],
            [`${OTHER}/b`, "status", 500, false],
        ]);
    });

    it("does not report 401, 403, 429 or another 4xx, and counts them as unclear", async () => {
        const { result } = await checked(["/a", "/b", "/c", "/d"], {
            [`${ORIGIN}/a`]: { status: 401 },
            [`${ORIGIN}/b`]: { status: 403 },
            [`${ORIGIN}/c`]: { status: 429 },
            [`${ORIGIN}/d`]: { status: 418 },
        });

        expect(brokenOf(result)).toStrictEqual([]);
        expect(result?.unclear).toBe(4);
        expect(result?.checked).toBe(4);
    });

    it("follows a redirect to its end and judges the end", async () => {
        const { result } = await checked(["/old", "/older"], {
            [`${ORIGIN}/missing`]: { status: 404 },
            [`${ORIGIN}/new`]: { status: 200 },
            [`${ORIGIN}/old`]: { headers: { location: "/new" }, status: 301 },
            [`${ORIGIN}/older`]: { headers: { location: "/missing" }, status: 302 },
        });

        expect(brokenOf(result)).toStrictEqual([[`${ORIGIN}/older`, "status", null, true]].map(() => [`${ORIGIN}/older`, "status", 404, true]));
    });

    it("reports a circle of redirects, but not a long chain that ends", async () => {
        const chain: Record<string, Answer> = {};

        for (let step = 0; step < 8; step += 1) {
            chain[`${ORIGIN}/c${String(step)}`] = { headers: { location: `/c${String(step + 1)}` }, status: 302 };
        }

        const { result } = await checked(["/a", "/c0"], {
            ...chain,
            [`${ORIGIN}/a`]: { headers: { location: "/b" }, status: 302 },
            [`${ORIGIN}/b`]: { headers: { location: "/a" }, status: 302 },
        });

        expect(brokenOf(result)).toStrictEqual([[`${ORIGIN}/a`, "loop", null, true]]);
        expect(result?.unclear).toBe(1);
    });

    it("reports a name that does not exist, whether the guard or the connection finds out, and a certificate that is not valid", async () => {
        const { result } = await checked(
            ["https://nowhere.test/", "https://unreachable.test/", "https://expired.test/", "https://selfsigned.test/"],
            {
                "https://expired.test/": { error: errorWith("CERT_HAS_EXPIRED") },
                "https://selfsigned.test/": { error: errorWith("DEPTH_ZERO_SELF_SIGNED_CERT") },
                "https://unreachable.test/": { error: errorWith("ENOTFOUND") },
            },
            { "nowhere.test": "ENOTFOUND" },
        );

        expect(brokenOf(result)).toStrictEqual([
            ["https://nowhere.test/", "dns", null, false],
            ["https://unreachable.test/", "dns", null, false],
            ["https://expired.test/", "tls", null, false],
            ["https://selfsigned.test/", "tls", null, false],
        ]);
    });

    it("does not report a private address, and never sends a request to it", async () => {
        const { calls, result } = await checked(["https://intranet.test/"], {}, { "intranet.test": "10.0.0.5" });

        expect(brokenOf(result)).toStrictEqual([]);
        expect(calls.some((call) => call.includes("intranet.test"))).toBe(false);
        expect(result?.unclear).toBe(1);
    });

    it("sends nothing to a private address written as a number", async () => {
        const { calls, result } = await checked(["http://10.0.0.5/admin", "http://127.0.0.1/"], {});

        expect(calls).toStrictEqual([]);
        expect(brokenOf(result)).toStrictEqual([]);
    });
});

describe("the link check: refused and reset connections", () => {
    it("reports a refused and a reset connection once the retry fails too, on the site and on another one", async () => {
        const { calls, result } = await checked(["/refused", "/reset", "https://far-a.test/refused", "https://far-b.test/reset"], {
            [`${ORIGIN}/refused`]: { error: errorWith("ECONNREFUSED") },
            [`${ORIGIN}/reset`]: { error: errorWith("ECONNRESET") },
            "https://far-a.test/refused": { error: errorWith("ECONNREFUSED") },
            "https://far-b.test/reset": { error: errorWith("ECONNRESET") },
        });

        expect(brokenOf(result)).toStrictEqual([
            [`${ORIGIN}/refused`, "refused", null, true],
            [`${ORIGIN}/reset`, "reset", null, true],
            ["https://far-a.test/refused", "refused", null, false],
            ["https://far-b.test/reset", "reset", null, false],
        ]);
        expect(calls.filter((call) => call.endsWith(`${ORIGIN}/refused`))).toStrictEqual([`HEAD ${ORIGIN}/refused`, `GET ${ORIGIN}/refused`]);
    });

    it("does not report a connection that works on the retry, and uses what the retry answers", async () => {
        const { calls, result } = await checked(["/flaky", "/gone-then"], {
            [`GET ${ORIGIN}/flaky`]: { status: 200 },
            [`GET ${ORIGIN}/gone-then`]: { status: 404 },
            [`HEAD ${ORIGIN}/flaky`]: { error: errorWith("ECONNRESET") },
            [`HEAD ${ORIGIN}/gone-then`]: { error: errorWith("ECONNREFUSED") },
        });

        expect(brokenOf(result)).toStrictEqual([[`${ORIGIN}/gone-then`, "status", 404, true]]);
        expect(calls.filter((call) => call.endsWith("/flaky"))).toStrictEqual([`HEAD ${ORIGIN}/flaky`, `GET ${ORIGIN}/flaky`]);
    });

    it("does not retry a name that does not exist or a certificate that is not valid", async () => {
        const { calls } = await checked(["https://expired.test/"], { "https://expired.test/": { error: errorWith("CERT_HAS_EXPIRED") } });

        expect(calls.filter((call) => !call.endsWith("/robots.txt"))).toStrictEqual(["HEAD https://expired.test/"]);
    });
});

describe("the link check: HEAD and GET", () => {
    it("asks with HEAD, and again with GET only when the server answers 405 or 501", async () => {
        const { calls, result } = await checked(["/a", "/b", "/c"], {
            [`GET ${ORIGIN}/a`]: { status: 404 },
            [`GET ${ORIGIN}/b`]: { status: 200 },
            [`HEAD ${ORIGIN}/a`]: { status: 405 },
            [`HEAD ${ORIGIN}/b`]: { status: 501 },
            [`HEAD ${ORIGIN}/c`]: { status: 403 },
        });

        expect(sorted(calls)).toStrictEqual([`GET ${ORIGIN}/a`, `GET ${ORIGIN}/b`, `HEAD ${ORIGIN}/a`, `HEAD ${ORIGIN}/b`, `HEAD ${ORIGIN}/c`]);
        expect(brokenOf(result)).toStrictEqual([[`${ORIGIN}/a`, "status", 404, true]]);
    });
});

describe("the link check: time", () => {
    it("reports a timeout on the site, not on another one", async () => {
        const fake = fakeTransport((request) => (request.url.pathname === "/robots.txt" ? { status: 404 } : { hang: true }));
        const result = await checkLinks(siteLinking(["/slow", `${OTHER}/slow`]), {
            fetch: { requestTimeoutMs: 20, resolve: resolver(), transport: fake.transport },
        });

        expect(brokenOf(result)).toStrictEqual([[`${ORIGIN}/slow`, "timeout", null, true]]);
        expect(result?.unclear).toBe(1);
        expect(result?.unanswered).toBe(0);
    });

    it("leaves what the deadline cuts off unanswered, not broken, and does not count the page as covered", async () => {
        const fake = fakeTransport(() => {
            return { hang: true };
        });
        const result = await checkLinks(siteLinking(["/a", "/b"]), { deadlineMs: 30, fetch: { resolve: resolver(), transport: fake.transport } });

        expect(brokenOf(result)).toStrictEqual([]);
        expect(result?.unanswered).toBe(2);
        expect(result?.pages.map((page) => page.isCovered)).toStrictEqual([false]);
    });

    it("takes only the time that is left until the instant it must be done", async () => {
        const fake = fakeTransport(() => {
            return { hang: true };
        });
        const result = await checkLinks(siteLinking(["/a"]), { fetch: { resolve: resolver(), transport: fake.transport }, until: Date.now() - 1 });

        expect(result?.unanswered).toBe(1);
        expect(fake.calls).toStrictEqual([]);
    });
});

describe("the link check: what it asks for", () => {
    it("asks each address once, however many pages link to it, and none of the links that are no addresses to check", async () => {
        const fake = fakeTransport(() => {
            return { status: 200 };
        });
        // eslint-disable-next-line no-script-url -- one of the links the check must skip
        const result = await checkLinks(
            siteLinking(["/a", "/a#top", "#top", "mailto:post@example.test", "tel:+4930123", "javascript:void(0)", "/b"], { "/second": ["/a", "/b", "/c"] }),
            {
                fetch: { resolve: resolver(), transport: fake.transport },
            },
        );

        expect(sorted(fake.calls)).toStrictEqual([`HEAD ${ORIGIN}/a`, `HEAD ${ORIGIN}/b`, `HEAD ${ORIGIN}/c`]);
        expect(result?.checked).toBe(3);
    });

    it("gives each page the broken targets of its own links", async () => {
        const fake = fakeTransport((request) => (request.url.pathname === "/gone" ? { status: 404 } : undefined));
        const result = await checkLinks(siteLinking(["/gone"], { "/clean": ["/fine"], "/other": ["/gone"] }), {
            fetch: { resolve: resolver(), transport: fake.transport },
        });

        expect(result?.pages.map((page) => [page.page, page.broken.length, page.isCovered])).toStrictEqual([
            [`${ORIGIN}/`, 1, true],
            [`${ORIGIN}/clean`, 0, true],
            [`${ORIGIN}/other`, 1, true],
        ]);
    });

    it("asks at most 3 addresses of one other host besides its robots.txt, 100 other addresses and 200 on the site, and counts the requests", async () => {
        const internal = Array.from({ length: 230 }, (_unused, index) => `/seite-${String(index)}`);
        const crowded = Array.from({ length: 12 }, (_unused, index) => `https://crowded.test/p${String(index)}`);
        const spread = Array.from({ length: 130 }, (_unused, index) => `https://host${String(index)}.test/`);
        const fake = fakeTransport(() => {
            return { status: 200 };
        });
        const result = await checkLinks(siteLinking([...crowded, ...internal, ...spread]), { fetch: { resolve: resolver(), transport: fake.transport } });
        const urls = fake.calls.map((call) => new URL(call.split(" ", 2)[1] ?? ""));
        const links = urls.filter((url) => url.pathname !== "/robots.txt");

        expect(urls.filter((url) => url.hostname === "crowded.test")).toHaveLength(4);
        expect(urls.filter((url) => url.hostname === "crowded.test" && url.pathname === "/robots.txt")).toHaveLength(1);
        expect(links.filter((url) => url.hostname === "example.test")).toHaveLength(200);
        expect(links.filter((url) => url.hostname !== "example.test")).toHaveLength(100);
        expect(result?.checked).toBe(300);
        expect(result?.notAsked).toBe(230 + 12 + 130 - 300);
    });

    it("chooses the same addresses when the pages of the sample change, as long as the pages every check reads stay the same", async () => {
        const fake = fakeTransport(() => {
            return { status: 200 };
        });
        const many = Array.from({ length: 150 }, (_unused, index) => `/fest-${String(index)}`);
        const base = siteLinking(many);
        const withSample = scan([...base.pages, pageAt("/sample", html(...many.map((path) => path.replace("/fest-", "/probe-"))), { role: "sample" })]);

        await checkLinks(withSample, { fetch: { resolve: resolver(), transport: fake.transport } });

        const asked = fake.calls.filter((call) => call.includes("/fest-")).length;

        expect(asked).toBe(150);
    });

    it("has nothing to check when the start page did not load", async () => {
        await expect(checkLinks({ origin: ORIGIN, pages: [] })).resolves.toBeUndefined();
    });
});

const ROBOTS = (rules: string): Answer => {
    return { body: rules, status: 200 };
};

/** A transport that answers robots.txt files by host (a body), and every other address with `answers`. */
const withRobots = (robots: Record<string, Answer>, answers: Record<string, Answer> = {}) =>
    fakeTransport((request) => (request.url.pathname === "/robots.txt" ? (robots[request.url.hostname] ?? { status: 404 }) : answers[request.url.href]));

const asked = (calls: string[]): string[] => calls.map((call) => call.split(" ", 2)[1] ?? "");

describe("the link check: robots.txt", () => {
    it("does not ask for an address on the site that the robots.txt the scan read disallows, and counts it", async () => {
        const fake = withRobots({});
        const robots: ScanRobots = { body: "User-agent: *\nDisallow: /privat", kind: "rules" };
        const result = await checkLinks(siteLinking(["/privat/a", "/privat", "/offen"], {}, { robots }), {
            fetch: { resolve: resolver(), transport: fake.transport },
        });

        expect(asked(fake.calls)).toStrictEqual([`${ORIGIN}/offen`]);
        expect(result).toMatchObject({ checked: 1, excluded: 2 });
    });

    it("asks for nothing on a site whose robots.txt could not be read, and for everything when it has no rules", async () => {
        const closed = withRobots({});
        const open = withRobots({});
        const base = siteLinking(["/a", "/b"]);

        await checkLinks({ ...base, robots: { kind: "closed" } }, { fetch: { resolve: resolver(), transport: closed.transport } });
        await checkLinks({ ...base, robots: { kind: "open" } }, { fetch: { resolve: resolver(), transport: open.transport } });

        expect(closed.calls).toStrictEqual([]);
        expect(asked(open.calls)).toStrictEqual([`${ORIGIN}/a`, `${ORIGIN}/b`]);
    });

    it("reads the robots.txt of another site once, skips what it disallows for the checker, and counts the file as one of the 4 requests to that host", async () => {
        const fake = withRobots({ "elsewhere.test": ROBOTS("User-agent: LanthariSiteCheck\nDisallow: /nein") });
        const many = ["/nein/1", ...Array.from({ length: 9 }, (_unused, index) => `/ja/${String(index)}`)].map((path) => `${OTHER}${path}`);
        const result = await checkLinks(siteLinking(many), { fetch: { resolve: resolver(), transport: fake.transport } });
        const calls = asked(fake.calls).filter((url) => url.startsWith(OTHER));

        expect(calls.filter((url) => url.endsWith("/robots.txt"))).toStrictEqual([`${OTHER}/robots.txt`]);
        expect(calls).toHaveLength(3);
        expect(calls).not.toContain(`${OTHER}/nein/1`);
        expect(result).toMatchObject({ checked: 2, excluded: 1 });
    });

    it("lets everything through when the robots.txt of another site is missing, and skips the host when it answers a server error or not in time", async () => {
        const fake = withRobots({ "broken.test": { status: 503 }, "gone.test": { status: 404 } });
        const slow = fakeTransport((request) => (request.url.pathname === "/robots.txt" ? { hang: true } : { status: 200 }));
        const result = await checkLinks(siteLinking(["https://gone.test/a", "https://broken.test/a"]), {
            fetch: { resolve: resolver(), transport: fake.transport },
        });
        const timedOut = await checkLinks(siteLinking(["https://slow.test/a"]), {
            fetch: { requestTimeoutMs: 20, resolve: resolver(), transport: slow.transport },
        });

        expect(asked(fake.calls)).toContain("https://gone.test/a");
        expect(asked(fake.calls)).not.toContain("https://broken.test/a");
        expect(result).toMatchObject({ checked: 1, excluded: 1 });
        expect(asked(slow.calls)).toStrictEqual(["https://slow.test/robots.txt"]);
        expect(timedOut).toMatchObject({ checked: 0, excluded: 1 });
    });

    it("still reports a link to a dead domain, a bad certificate or a refused connection, because the robots.txt fetch fails the same way", async () => {
        const fake = fakeTransport((request) => {
            if (request.url.hostname === "expired.test") {
                return { error: errorWith("CERT_HAS_EXPIRED") };
            }

            return request.url.hostname === "refused.test" ? { error: errorWith("ECONNREFUSED") } : undefined;
        });
        const result = await checkLinks(siteLinking(["https://nowhere.test/", "https://expired.test/", "https://refused.test/"]), {
            fetch: { resolve: resolver({ "nowhere.test": "ENOTFOUND" }), transport: fake.transport },
        });

        expect(brokenOf(result).map((entry) => [entry[0], entry[1]])).toStrictEqual([
            ["https://nowhere.test/", "dns"],
            ["https://expired.test/", "tls"],
            ["https://refused.test/", "refused"],
        ]);
        expect(result?.excluded).toBe(0);
    });
});

describe("the link check: the links the service knows", () => {
    const known = (url: string, extra: Partial<KnownLink> = {}): KnownLink => {
        return { pages: [`${ORIGIN}/`], url, ...extra };
    };
    const BROKEN = { problem: "status", status: 404 } as const;
    const run = async (hrefs: string[], rotation: LinkRotation, answers: Record<string, Answer> = {}, options: { deadlineMs?: number } = {}) => {
        const fake = fakeTransport((request) => answers[request.url.href]);
        const result = await checkLinks(siteLinking(hrefs), { ...options, fetch: { resolve: resolver(), transport: fake.transport }, rotation });

        return { ...fake, result };
    };

    it("asks the window first, in its order, then the addresses of the pages that the service does not know, within the budget", async () => {
        const window = Array.from({ length: 150 }, (_unused, index) => `${ORIGIN}/fenster-${String(index)}`);
        const { calls, result } = await run(["/neu-1", "/neu-2", ...window.slice(0, 10).map((url) => new URL(url).pathname), "/neu-3"], {
            isKnownCut: false,
            known: window.map((url) => known(url)),
            window,
        });
        const order = asked(calls);

        expect(order.slice(0, 150)).toStrictEqual(window);
        expect(order.slice(150)).toStrictEqual([`${ORIGIN}/neu-1`, `${ORIGIN}/neu-2`, `${ORIGIN}/neu-3`]);
        expect(result?.checked).toBe(153);
    });

    it("stops at the budget inside the window, and counts what it left out", async () => {
        const window = Array.from({ length: 230 }, (_unused, index) => `${ORIGIN}/f-${String(index)}`);
        const { calls, result } = await run(["/neu"], { isKnownCut: false, known: window.map((url) => known(url)), window });

        expect(asked(calls)).toStrictEqual(window.slice(0, 200));
        expect(result).toMatchObject({ checked: 200, notAsked: 31 });
    });

    it("keeps a broken address that was not asked reported on the page that links to it, and does not call a page covered that it cannot settle", async () => {
        const rotation: LinkRotation = { isKnownCut: false, known: [known(`${ORIGIN}/alt`, { broken: BROKEN })], window: [] };
        const { calls, result } = await run(["/alt", "/neu"], rotation);

        expect(asked(calls)).toStrictEqual([`${ORIGIN}/neu`]);
        expect(brokenOf(result)).toStrictEqual([[`${ORIGIN}/alt`, "status", 404, true]]);
        expect(result?.pages.map((page) => page.isCovered)).toStrictEqual([true]);

        // When the list of broken addresses was cut, a page with an address that was not asked cannot be settled.
        const cut = await run(["/alt", "/neu"], { ...rotation, isKnownCut: true });

        expect(cut.result?.pages.map((page) => page.isCovered)).toStrictEqual([false]);
    });

    it("closes it when it is asked again and answers, and keeps it when the answer says nothing or does not come", async () => {
        const rotation: LinkRotation = {
            isKnownCut: false,
            known: [known(`${ORIGIN}/a`, { broken: BROKEN }), known(`${ORIGIN}/b`, { broken: BROKEN }), known(`${ORIGIN}/c`, { broken: BROKEN })],
            window: [`${ORIGIN}/a`, `${ORIGIN}/b`, `${ORIGIN}/c`],
        };
        const { result } = await run(["/a", "/b", "/c"], rotation, {
            [`${ORIGIN}/a`]: { status: 200 },
            [`${ORIGIN}/b`]: { status: 403 },
            [`${ORIGIN}/c`]: { status: 410 },
        });

        expect(brokenOf(result)).toStrictEqual([
            [`${ORIGIN}/b`, "status", 404, true],
            [`${ORIGIN}/c`, "status", 410, true],
        ]);

        const late = await run(["/a"], { ...rotation, window: [`${ORIGIN}/a`] }, {}, { deadlineMs: 0 });

        expect(brokenOf(late.result)).toStrictEqual([[`${ORIGIN}/a`, "status", 404, true]]);
        expect(late.result?.unanswered).toBe(1);
        expect(late.result?.pages.map((page) => page.isCovered)).toStrictEqual([true]);
    });

    it("drops only the addresses a page no longer links to, and says so", async () => {
        const rotation: LinkRotation = {
            isKnownCut: false,
            known: [
                known(`${ORIGIN}/weg`, { broken: BROKEN }),
                known(`${ORIGIN}/bleibt`, { broken: BROKEN }),
                known(`${ORIGIN}/anders`, { broken: BROKEN, pages: [`${ORIGIN}/nicht-gelesen`] }),
            ],
            window: [],
        };
        const { result } = await run(["/bleibt"], rotation);

        expect(brokenOf(result)).toStrictEqual([[`${ORIGIN}/bleibt`, "status", 404, true]]);
        expect(result?.report.dropped).toStrictEqual([{ page: `${ORIGIN}/`, url: `${ORIGIN}/weg` }]);
    });

    it("reports what it asked, with the answer, and every target of the pages it read", async () => {
        const rotation: LinkRotation = { isKnownCut: false, known: [], window: [] };
        const { result } = await run(["/gut", "/weg", "/gesperrt"], rotation, { [`${ORIGIN}/gesperrt`]: { status: 403 }, [`${ORIGIN}/weg`]: { status: 404 } });

        expect(result?.report.asked).toStrictEqual([
            { isInternal: true, pages: [`${ORIGIN}/`], requests: 1, state: "ok", url: `${ORIGIN}/gut` },
            { isInternal: true, pages: [`${ORIGIN}/`], problem: "status", requests: 1, state: "broken", status: 404, url: `${ORIGIN}/weg` },
            { isInternal: true, pages: [`${ORIGIN}/`], requests: 1, state: "unclear", url: `${ORIGIN}/gesperrt` },
        ]);
        expect(result?.report.found).toStrictEqual([{ page: `${ORIGIN}/`, targets: [`${ORIGIN}/gut`, `${ORIGIN}/weg`, `${ORIGIN}/gesperrt`] }]);
        expect(result?.report.isFoundCut).toBe(false);
    });

    it("treats the other spelling of an address as another address: it is asked, and the old spelling's answer is not carried to it", async () => {
        const rotation: LinkRotation = { isKnownCut: false, known: [known("http://partner.test/x", { broken: { problem: "refused" } })], window: [] };
        const { calls, result } = await run(["https://www.partner.test/x"], rotation);

        expect(asked(calls)).toContain("https://www.partner.test/x");
        expect(brokenOf(result)).toStrictEqual([]);
        // The old spelling is no longer linked by the page, so the service is told to drop it.
        expect(result?.report.dropped).toStrictEqual([{ page: `${ORIGIN}/`, url: "http://partner.test/x" }]);
    });
});

const WWW = /^www\./;

const hostCalls = (calls: string[], host: string): string[] => calls.filter((call) => new URL(call.split(" ", 2)[1] ?? "").hostname.replace(WWW, "") === host);

describe("the link check: the 4 requests to one other host", () => {
    const REDIRECT = (to: string): Answer => {
        return { headers: { location: to }, status: 301 };
    };

    it("counts every request to a host, the robots.txt, the retries and the redirect hops, and leaves the rest unanswered", async () => {
        // Three links that each redirect once would make 1 + 3 + 3 = 7 requests; the host gets 4.
        const fake = fakeTransport((request) => (request.url.pathname.startsWith("/l") ? REDIRECT(`https://far.test/ziel${request.url.pathname}`) : undefined));
        const result = await checkLinks(siteLinking(["https://far.test/l1", "https://far.test/l2", "https://far.test/l3"]), {
            fetch: { resolve: resolver(), transport: fake.transport },
        });

        expect(hostCalls(fake.calls, "far.test")).toHaveLength(4);
        expect(result?.unanswered).toBe(2);
        expect(result?.report.asked.map((entry) => [entry.url.slice(-2), entry.state, entry.requests])).toStrictEqual([
            ["l1", "ok", 2],
            ["l2", "unanswered", 1],
            ["l3", "unanswered", 0],
        ]);
    });

    it("counts the retry of a refused host too: the robots.txt and the first link's two tries, then one try of the next, then no more", async () => {
        const fake = fakeTransport((request) => (request.url.pathname === "/robots.txt" ? { status: 404 } : { error: errorWith("ECONNREFUSED") }));
        const result = await checkLinks(siteLinking(["https://far.test/a", "https://far.test/b", "https://far.test/c"]), {
            fetch: { resolve: resolver(), transport: fake.transport },
        });

        expect(hostCalls(fake.calls, "far.test")).toHaveLength(4);
        expect(brokenOf(result).map((entry) => entry[0])).toStrictEqual(["https://far.test/a"]);
    });

    it("reads the robots.txt of a host once, whatever scheme and www the links write", async () => {
        const fake = fakeTransport(() => undefined);

        await checkLinks(siteLinking(["http://far.test/a", "https://far.test/b", "https://www.far.test/c"]), {
            fetch: { resolve: resolver(), transport: fake.transport },
        });

        expect(fake.calls.filter((call) => call.endsWith("/robots.txt"))).toHaveLength(1);
        expect(hostCalls(fake.calls, "far.test")).toHaveLength(4);
    });

    it("plans three links for a host together with its www spelling, not three for each", async () => {
        const fake = fakeTransport(() => undefined);
        const result = await checkLinks(
            siteLinking(["https://www.far.test/a", "https://far.test/b", "https://www.far.test/c", "https://far.test/d", "https://far.test/e"]),
            { fetch: { resolve: resolver(), transport: fake.transport } },
        );

        expect(result).toMatchObject({ checked: 3, notAsked: 2 });
        expect(hostCalls(fake.calls, "far.test")).toHaveLength(4);
    });

    it("counts the hops of a robots.txt that redirects, and does not count the checked site's own requests", async () => {
        const fake = fakeTransport((request) =>
            request.url.pathname === "/robots.txt" && request.url.hostname === "far.test" ? REDIRECT("https://far.test/robots-neu.txt") : undefined,
        );
        const internal = Array.from({ length: 40 }, (_unused, index) => `/seite-${String(index)}`);

        await checkLinks(siteLinking(["https://far.test/a", "https://far.test/b", ...internal]), { fetch: { resolve: resolver(), transport: fake.transport } });

        expect(hostCalls(fake.calls, "far.test")).toHaveLength(4);
        expect(hostCalls(fake.calls, "example.test")).toHaveLength(40);
    });
});

describe("the link check: robots.txt along a redirect", () => {
    it("does not request what the robots.txt of the host a redirect leads to disallows", async () => {
        const fake = withRobots(
            { "victim.test": ROBOTS("User-agent: *\nDisallow: /private") },
            { [`${ORIGIN}/go`]: { headers: { location: "https://victim.test/private/data" }, status: 302 } },
        );
        const result = await checkLinks(siteLinking(["/go"]), { fetch: { resolve: resolver(), transport: fake.transport } });

        expect(asked(fake.calls)).not.toContain("https://victim.test/private/data");
        expect(result).toMatchObject({ checked: 0, excluded: 1 });
    });

    it("does not follow a redirect to a path of the same site that its robots.txt disallows", async () => {
        const fake = fakeTransport((request) => (request.url.pathname === "/alt" ? { headers: { location: "/privat/neu" }, status: 301 } : undefined));
        const robots: ScanRobots = { body: "User-agent: *\nDisallow: /privat", kind: "rules" };
        const result = await checkLinks(siteLinking(["/alt"], {}, { robots }), { fetch: { resolve: resolver(), transport: fake.transport } });

        expect(asked(fake.calls)).toStrictEqual([`${ORIGIN}/alt`]);
        expect(result?.excluded).toBe(1);
    });

    it("counts the robots.txt of the host a redirect leads to against that host's requests", async () => {
        const fake = withRobots({}, { [`${ORIGIN}/go`]: { headers: { location: "https://far.test/ziel" }, status: 302 } });

        await checkLinks(siteLinking(["/go"]), { fetch: { resolve: resolver(), transport: fake.transport } });

        expect(hostCalls(fake.calls, "far.test").map((call) => call.split(" ", 1)[0])).toStrictEqual(["GET", "HEAD"]);
    });
});

describe("the link check: robots.txt size", () => {
    it("reads at most 512 KiB of a robots.txt: a rule after that is not seen", async () => {
        const filler = "# padding padding padding padding padding\n".repeat(15_000);
        const fake = withRobots({ "far.test": { body: `User-agent: *\n${filler}Disallow: /nein\n`, status: 200 } });
        const result = await checkLinks(siteLinking(["https://far.test/nein"]), { fetch: { resolve: resolver(), transport: fake.transport } });

        expect(filler.length).toBeGreaterThan(512 * 1024);
        expect(result).toMatchObject({ checked: 1, excluded: 0 });
    });
});

describe("the link check: pages and addresses that cannot be stored whole", () => {
    const rotation: LinkRotation = { isKnownCut: false, known: [], window: [] };

    it("sends a long page address shortened, the same way every time, and matches it again to drop an address", async () => {
        const long = `/${"p".repeat(700)}`;
        const fake = fakeTransport(() => undefined);
        const pages = [pageAt("/", html("/a")), pageAt(long, html("/b"), { role: "navigation" })];
        const result = await checkLinks(scan(pages), { fetch: { resolve: resolver(), transport: fake.transport }, rotation });
        const sent = result?.report.found.map((entry) => entry.page) ?? [];

        expect(sent[1]?.length).toBeLessThanOrEqual(512);
        expect(sent[1]).not.toBe(`${ORIGIN}${long}`);

        const again = await checkLinks(scan(pages), {
            fetch: { resolve: resolver(), transport: fakeTransport(() => undefined).transport },
            rotation: { ...rotation, known: [{ pages: [sent[1] ?? ""], url: `${ORIGIN}/weg` }] },
        });

        expect(again?.report.dropped).toStrictEqual([{ page: sent[1], url: `${ORIGIN}/weg` }]);
        expect(result?.report.asked.every((entry) => entry.pages.every((page) => page.length <= 512))).toBe(true);
    });

    it("names the pages that link to an address it asked, so an address whose page was cut from `found` still has one", async () => {
        const fake = fakeTransport((request) => (request.url.pathname === "/weg" ? { status: 404 } : undefined));
        const result = await checkLinks(siteLinking(["/weg"], { "/zweit": ["/weg"] }), { fetch: { resolve: resolver(), transport: fake.transport }, rotation });

        expect(result?.report.asked.find((entry) => entry.url.endsWith("/weg"))?.pages).toStrictEqual([`${ORIGIN}/`, `${ORIGIN}/zweit`]);
    });

    it("does not call a page covered whose targets were cut from what it tells the service", async () => {
        const links = (offset: number) => Array.from({ length: 2000 }, (_unused, index) => `/x-${String(offset + index)}`);
        const fake = fakeTransport(() => undefined);
        const result = await checkLinks(siteLinking(links(0), { "/zweit": links(2000) }), {
            fetch: { resolve: resolver(), transport: fake.transport },
            rotation,
        });

        expect(result?.report.isFoundCut).toBe(true);
        expect(result?.pages.map((entry) => entry.isCovered)).toStrictEqual([true, false]);
    });

    it("closes the finding of a link that was broken and is asked again and works, though most of the site's links are neither asked nor known", async () => {
        const fixed = `${ORIGIN}/repariert`;
        const others = Array.from({ length: 599 }, (_unused, index) => `/andere-${String(index)}`);
        const fake = fakeTransport(() => undefined);
        const result = await checkLinks(siteLinking(["/repariert", ...others]), {
            fetch: { resolve: resolver(), transport: fake.transport },
            rotation: { isKnownCut: false, known: [{ broken: { problem: "status", status: 404 }, pages: [`${ORIGIN}/`], url: fixed }], window: [fixed] },
        });

        expect(brokenOf(result)).toStrictEqual([]);
        expect(result?.pages.map((entry) => entry.isCovered)).toStrictEqual([true]);
    });
});
