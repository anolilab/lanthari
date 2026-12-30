import { randomBytes } from "node:crypto";
import type { Server } from "node:http";
import { createServer } from "node:http";
import { crc32, deflateSync } from "node:zlib";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { findLocalBrowser } from "@/lib/local-browser";
import { createBrowserSource } from "@/lib/site-check/capture/browser-source";
import performanceScanFromTicket from "@/lib/site-check/performance/from-ticket";
import { measurePerformance } from "@/lib/site-check/performance/measure-site.server";
import { sealPerformanceTicket } from "@/lib/site-check/performance/ticket";
import type { PerformanceScan } from "@/lib/site-check/performance/types";
import performanceRules from "@/lib/site-check/rules/performance/registry";
import { runRules } from "@/lib/site-check/rules/run-rules";

/**
 * The page speed path end to end, without the server function: a hand-written site on 127.0.0.1 is measured in a real
 * browser set to a phone on slow 4G, sealed into a ticket, opened again and judged by the rules. Also that the conditions
 * really apply (the same page is measured again without them and is faster), that a browser that cannot be set to them
 * measures nothing, and that a page which leaves for another site is not measured.
 */

const chromiumPath = findLocalBrowser();
const SECRET = "test-secret-with-more-than-thirty-two-characters";

const isLoopback = (hostname: string): boolean => hostname === "127.0.0.1" || hostname === "localhost";

/** A PNG of random pixels: it does not compress, so its size is known and it is large enough to be worth shrinking. */
const noisePng = (width: number, height: number): Buffer => {
    const chunk = (type: string, data: Buffer): Buffer => {
        const body = Buffer.concat([Buffer.from(type), data]);
        const length = Buffer.alloc(4);
        const checksum = Buffer.alloc(4);

        length.writeUInt32BE(data.length);
        checksum.writeUInt32BE(crc32(body));

        return Buffer.concat([length, body, checksum]);
    };
    const header = Buffer.alloc(13);

    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header.set([8, 2, 0, 0, 0], 8);

    const rows = Buffer.concat(Array.from({ length: height }, () => Buffer.concat([Buffer.from([0]), randomBytes(width * 3)])));

    return Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk("IHDR", header),
        chunk("IDAT", deflateSync(rows)),
        chunk("IEND", Buffer.alloc(0)),
    ]);
};

const WIDE = noisePng(1200, 40);
const BIG = noisePng(600, 200);

/** The start page: two images, one delivered much wider than shown, a script that keeps the processor busy after the load, and content that jumps. */
const START = `<!doctype html><html lang="de"><head><title>Start</title><meta name="viewport" content="width=device-width, initial-scale=1"></head><body>
<h1>Start</h1><img src="/wide.png" width="200" height="6" alt=""><img src="/big.png" width="600" height="200" alt="">
<p>Die Seite selbst.</p>
<script>
// Both start after the load, when the first paint is long done: the work is a fixed number of steps, so a slower processor takes longer for it.
addEventListener("load", () => {
    setTimeout(() => { let sum = 0; for (let index = 0; index < 150_000_000; index += 1) { sum += index % 7; } document.title = String(sum); }, 300);
    setTimeout(() => { const block = document.createElement("div"); block.style.height = "300px"; block.textContent = "später"; document.body.prepend(block); }, 100);
});
</script></body></html>`;

const PLAIN = `<!doctype html><html lang="de"><head><title>Plain</title></head><body><h1>Plain</h1><p>Text.</p></body></html>`;

describe.skipIf(!chromiumPath)("the page speed path of the site check", () => {
    let server: Server;
    let alias: Server;
    let origin: string;
    let aliasOrigin: string;
    /** What the start page does: load, or keep the connection open for good. */
    let startMode: "hang" | "leave" | "page" = "page";

    /** A page that is loaded and then sends the browser to another site of its own accord, while the measurement waits for the network to go quiet. */
    const leavingPage = (): string =>
        `<!doctype html><html lang="de"><head><title>Leaves</title></head><body><h1>Leaves</h1><script>setTimeout(() => { location.href = "http://localhost:${new URL(origin).port}/plain"; }, 1500);</script></body></html>`;

    const measure = async (pinned: string[], options: Parameters<typeof measurePerformance>[2] = {}): Promise<PerformanceScan> => {
        const source = createBrowserSource({ env: {}, findBrowser: () => chromiumPath, isProd: false, timeoutMs: 25_000 });
        const outcome = await measurePerformance(origin, pinned, { allow: isLoopback, budgetMs: 70_000, source, ...options });

        if (!outcome.ok) {
            throw new Error(outcome.error);
        }

        return outcome.scan;
    };

    beforeAll(async () => {
        server = createServer((request, response) => {
            const path = request.url ?? "";

            switch (path) {
                case "/away": {
                    // Another host: another site for the guard and for the measurement.
                    response.writeHead(302, { Location: `http://localhost:${new URL(origin).port}/plain` }).end();

                    break;
                }
                case "/framed": {
                    // An embed from another host (a frame the check does not load), and an image from an address the guard refuses.
                    response
                        .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
                        .end(
                            `<!doctype html><html lang="de"><head><title>Framed</title></head><body><h1>Framed</h1><img src="/big.png" width="600" height="200" alt=""><img src="http://192.0.2.1/refused.png" width="10" height="10" alt=""><iframe src="http://localhost:${new URL(origin).port}/plain" title="Karte" width="300" height="150"></iframe></body></html>`,
                        );

                    break;
                }
                case "/many": {
                    // Eight images, each from a host of its own: lookups the check must not do without end.
                    const images = Array.from(
                        { length: 8 },
                        (_unused, index) => `<img src="http://h${String(index)}.invalid/a.png" width="10" height="10" alt="">`,
                    ).join("");

                    response
                        .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
                        .end(`<!doctype html><html lang="de"><head><title>Many</title></head><body><h1>Many</h1>${images}</body></html>`);

                    break;
                }
                case "/broken": {
                    // Broken for a visitor: missing, missing without a size or a text, and moved to an address that is missing. Not broken, or not ours to say: the rest.
                    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
                        .end(`<!doctype html><html lang="de"><head><title>Broken</title></head><body><h1>Broken</h1>
<img src="/gone.png" width="60" height="20" alt="Foto"><img src="/gone-plain.png" alt=""><img src="/moved.png" width="60" height="20" alt="">
<img src="/big.png" width="60" height="20" alt=""><img src="/gone-with-picture.png" width="60" height="20" alt=""><img src="/closed.png" width="60" height="20" alt="">
<img src="http://192.0.2.1/refused.png" width="60" height="20" alt=""><img src="/gone-swapped.png" onerror="this.onerror = null; this.src = '/big.png'" width="60" height="20" alt="">
<img src="/gone-hidden.png" onerror="this.style.display = 'none'" width="60" height="20" alt=""><img src="/gone-pixel.png" width="1" height="1" alt="">
<img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E" alt=""><div style="height: 9000px"></div><img src="/gone-later.png" loading="lazy" width="60" height="20" alt=""></body></html>`);

                    break;
                }
                case "/closed.png": {
                    response.writeHead(403).end();

                    break;
                }
                case "/gone-with-picture.png": {
                    response.writeHead(404, { "Content-Type": "image/png" }).end(BIG);

                    break;
                }
                case "/moved.png": {
                    response.writeHead(302, { Location: "/gone-moved.png" }).end();

                    break;
                }
                case "/unframed": {
                    response
                        .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
                        .end(
                            `<!doctype html><html lang="de"><head><title>Unframed</title></head><body><h1>Unframed</h1><img src="/big.png" width="600" height="200" alt=""></body></html>`,
                        );

                    break;
                }
                case "/closes": {
                    // Loaded fine, then it moves itself to a path that the site's robots.txt closes to the check, while the measurement waits for the network to go quiet.
                    response
                        .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
                        .end(
                            `<!doctype html><html lang="de"><head><title>Closes</title></head><body><h1>Closes</h1><script>setTimeout(() => { location.href = "/closed"; }, 1500);</script></body></html>`,
                        );

                    break;
                }
                case "/leaves": {
                    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(leavingPage());

                    break;
                }
                case "/big.png": {
                    response.writeHead(200, { "Content-Type": "image/png" }).end(BIG);

                    break;
                }
                case "/wide.png": {
                    response.writeHead(200, { "Content-Type": "image/png" }).end(WIDE);

                    break;
                }
                default: {
                    if (path.startsWith("/gone")) {
                        response.writeHead(404, { "Content-Type": "text/html" }).end("<p>Nicht gefunden</p>");
                    } else if (path === "/" && startMode === "leave") {
                        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(leavingPage());
                    } else if (path === "/" && startMode === "hang") {
                        // The document starts and never ends: the load event never comes.
                        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
                        response.write("<h1>Start</h1>");
                    } else {
                        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(path === "/" ? START : PLAIN);
                    }
                }
            }
        });
        await new Promise<void>((resolve) => {
            server.listen(0, "127.0.0.1", resolve);
        });

        const address = server.address();

        if (!address || typeof address === "string") {
            throw new Error("The test server has no port.");
        }

        origin = `http://127.0.0.1:${String(address.port)}`;

        // An address that moves to another domain for good, as an alias of the site does.
        alias = createServer((_request, response) => {
            response.writeHead(301, { Location: `http://localhost:${String(address.port)}/plain` }).end();
        });
        await new Promise<void>((resolve) => {
            alias.listen(0, "127.0.0.1", resolve);
        });

        const aliasAddress = alias.address();

        if (!aliasAddress || typeof aliasAddress === "string") {
            throw new Error("The alias server has no port.");
        }

        aliasOrigin = `http://127.0.0.1:${String(aliasAddress.port)}`;
    });

    afterAll(async () => {
        // A connection that was held open on purpose would keep the server from closing.
        server.closeAllConnections();
        await Promise.all(
            [server, alias].map(
                async (listening) =>
                    new Promise<void>((resolve) => {
                        listening.close(() => {
                            resolve();
                        });
                    }),
            ),
        );
    });

    it("reports the images that are broken for a visitor, and no other", async () => {
        const scan = await measure(["/broken", "/plain"]);
        const metricsOf = (path: string) =>
            scan.pages.flatMap((page) => (page.state === "measured" && page.url === `${origin}${path}` ? [page.metrics] : []))[0];

        expect(metricsOf("/broken")?.brokenImages).toStrictEqual({ count: 3, name: "gone-plain.png", status: 404 });
        expect(metricsOf("/plain")?.brokenImages).toStrictEqual({ count: 0, name: "", status: 0 });
    }, 90_000);

    it("measures the start page and a pinned page, seals them, opens them again and judges them", async () => {
        const scan = await measure(["/plain", "/plain", "//evil.test/x", "https://evil.test/", "/away"]);

        expect(scan.notRun).toBeUndefined();
        expect(scan.pages.map((page) => [page.role, page.state, page.url.replace(origin, "")])).toStrictEqual([
            ["start", "measured", "/"],
            ["pinned", "measured", "/plain"],
            ["pinned", "not-measured", "/away"],
        ]);
        expect(scan.pages.at(-1)).toMatchObject({ reason: "site-differs" });

        const start = scan.pages[0];

        if (start?.state !== "measured") {
            throw new Error("the start page was not measured");
        }

        const { metrics } = start;

        expect(metrics.bytes.image).toBeGreaterThan(BIG.length + WIDE.length - 2000);
        expect(metrics.requests).toBeGreaterThanOrEqual(3);
        expect(metrics.ttfb).toBeGreaterThan(0);
        expect(metrics.fcp).toBeGreaterThan(0);
        expect(metrics.lcp).toBeGreaterThan(0);
        expect(metrics.cls).toBeGreaterThan(0);
        expect(metrics.tbt).toBeGreaterThan(100);
        // 1200 px delivered, 200 css px shown at a pixel ratio of 1.75: oversized. The other is delivered at 600 px for 600 css px shown, which is not.
        expect(metrics.images.map((image) => [image.name, image.isOversized])).toStrictEqual([
            ["big.png", false],
            ["wide.png", true],
        ]);

        const ticket = sealPerformanceTicket(SECRET, origin, scan) ?? "";
        const opened = performanceScanFromTicket(SECRET, origin, { performance: ticket }, `${origin}/`);

        expect(JSON.stringify(opened)).toBe(JSON.stringify(scan));

        const findings = runRules(performanceRules, opened).map((finding) => [finding.ruleId, finding.state, String(finding.values.url).replace(origin, "")]);

        expect(findings).toContainEqual(["performance-images-oversized", "found", "/"]);
        expect(findings).toContainEqual(["performance-cls-high", "found", "/"]);
        expect(findings).toContainEqual(["performance-page-not-measured", "not-tested", "/away"]);
    }, 90_000);

    it("applies the phone conditions: the same page is slower and blocks longer than without them", async () => {
        const free = { cpuSlowdown: 1, network: { downloadThroughput: -1, latency: 0, offline: false, uploadThroughput: -1 } };
        const timed = async (throttle?: typeof free): Promise<{ ms: number; scan: PerformanceScan }> => {
            const started = Date.now();
            const scan = await measure([], { throttle });

            return { ms: Date.now() - started, scan };
        };
        const throttled = await timed();
        const unthrottled = await timed(free);
        const tbtOf = (scan: PerformanceScan): number => (scan.pages[0]?.state === "measured" ? (scan.pages[0].metrics.tbt ?? -1) : -1);
        const loadOf = (scan: PerformanceScan): number => (scan.pages[0]?.state === "measured" ? (scan.pages[0].metrics.lcp ?? 0) : -1);

        // About 500 KB at 200 KB/s is at least 2.5 s of transfer that the free run does not have.
        expect(throttled.ms - unthrottled.ms).toBeGreaterThan(2000);
        // The same work takes about four times as long on the slowed processor.
        expect(tbtOf(throttled.scan)).toBeGreaterThan(tbtOf(unthrottled.scan) + 150);
        expect(loadOf(throttled.scan)).toBeGreaterThan(0);
    }, 120_000);

    it("measures nothing when the browser cannot be set to the conditions, and says so", async () => {
        // A number that is none: the browser refuses the setting, as one without the protocol controls would.
        const scan = await measure(["/plain"], {
            throttle: { cpuSlowdown: NaN, network: { downloadThroughput: 200_000, latency: 150, offline: false, uploadThroughput: 93_750 } },
        });

        expect(scan.notRun).toBe("not-throttled");
        expect(scan.pages.every((page) => page.state === "not-measured")).toBe(true);
        expect(runRules(performanceRules, scan).map((finding) => [finding.state, finding.values.reason])).toStrictEqual([["not-tested", "not-throttled"]]);
    }, 60_000);

    it("does not measure a page whose time has run out and says the time ran out", async () => {
        const scan = await measure(["/plain"], { budgetMs: 5000 });

        expect(scan.pages.map((page) => [page.state, page.state === "not-measured" ? page.reason : undefined])).toStrictEqual([["not-measured", "deadline"]]);
    }, 30_000);

    it("does not load an address the guard refuses, and gives the pinned pages the start page's reason without trying them", async () => {
        const scan = await measure(["/plain"], { allow: () => false });

        expect(scan.pages.map((page) => [page.state, page.state === "not-measured" ? page.reason : undefined])).toStrictEqual([
            ["not-measured", "blocked"],
            ["not-measured", "start-page"],
        ]);
    }, 30_000);

    it("files a start page that moved to another domain under the address it reached, for the judge to compare with the page loader's", async () => {
        const outcome = await measurePerformance(aliasOrigin, [], {
            allow: isLoopback,
            budgetMs: 40_000,
            source: createBrowserSource({ env: {}, findBrowser: () => chromiumPath, isProd: false, timeoutMs: 25_000 }),
        });

        if (!outcome.ok) {
            throw new Error(outcome.error);
        }

        const reached = `http://localhost:${new URL(origin).port}/plain`;

        expect(outcome.scan.pages.map((page) => [page.role, page.state, page.url])).toStrictEqual([["start", "measured", reached]]);

        const ticket = sealPerformanceTicket(SECRET, aliasOrigin, outcome.scan) ?? "";

        // The loader reached the same place: the measurement counts. Had it reached another site, it would not.
        expect(performanceScanFromTicket(SECRET, aliasOrigin, { performance: ticket }, reached).pages).toHaveLength(1);
        expect(performanceScanFromTicket(SECRET, aliasOrigin, { performance: ticket }, "https://another-site.test/").notRun).toBe("site-differs");
    }, 60_000);

    it("counts a frame it did not load, and does not count a request the guard refused as one the page made", async () => {
        const scan = await measure(["/framed", "/unframed"]);
        const [, framed, unframed] = scan.pages;

        if (framed?.state !== "measured" || unframed?.state !== "measured") {
            throw new Error("the pages were not measured");
        }

        expect(framed.frames).toStrictEqual({ count: 1, hosts: ["localhost"] });
        expect(unframed.frames).toBeUndefined();
        // The refused image and the refused frame were announced to the browser's network log but never sent: the page made as many requests as the one without them.
        expect(framed.metrics.requests).toBe(unframed.metrics.requests);

        // Through the ticket, as the rules get the measurement in production.
        const opened = performanceScanFromTicket(SECRET, origin, { performance: sealPerformanceTicket(SECRET, origin, scan) ?? "" }, `${origin}/`);
        const notes = runRules(performanceRules, opened).filter((finding) => finding.ruleId === "performance-frames-not-loaded");

        expect(notes.map((finding) => [finding.state, String(finding.values.url).replace(origin, ""), finding.values.count])).toStrictEqual([
            ["not-tested", "/framed", 1],
        ]);
    }, 120_000);

    it("says that a page asked for more hosts than the check looks up, and does not for a page that did not", async () => {
        const looked = new Set<string>();
        const scan = await measure(["/many", "/unframed"], {
            maxHosts: 4,
            resolve: async (host) => {
                looked.add(host);

                return [];
            },
        });

        expect(scan.pages.map((page) => [page.state === "measured" ? page.isCapped : undefined, page.url.replace(origin, "")])).toStrictEqual([
            [undefined, "/"],
            [true, "/many"],
            [undefined, "/unframed"],
        ]);
        // Four hosts were looked up, the other four were refused without a lookup.
        expect(looked.size).toBe(4);
        const opened = performanceScanFromTicket(SECRET, origin, { performance: sealPerformanceTicket(SECRET, origin, scan) ?? "" }, `${origin}/`);

        expect(
            runRules(performanceRules, opened)
                .filter((finding) => finding.ruleId === "performance-measurement-capped")
                .map((finding) => String(finding.values.url).replace(origin, "")),
        ).toStrictEqual(["/many"]);
    }, 120_000);

    it("does not file another site's timings under a page that sent the browser away while it was measured", async () => {
        const pinned = await measure(["/leaves"]);

        expect(
            pinned.pages.map((page) => [page.role, page.state, page.state === "not-measured" ? page.reason : undefined, page.url.replace(origin, "")]),
        ).toStrictEqual([
            ["start", "measured", undefined, "/"],
            ["pinned", "not-measured", "site-differs", "/leaves"],
        ]);

        startMode = "leave";

        try {
            const start = await measure(["/plain"]);

            expect(start.pages.map((page) => [page.role, page.state, page.state === "not-measured" ? page.reason : undefined])).toStrictEqual([
                ["start", "not-measured", "site-differs"],
                ["pinned", "not-measured", "start-page"],
            ]);
        } finally {
            startMode = "page";
        }
    }, 120_000);

    it("says a page was not read, not that it left for another site, when it moved itself to a path the file closes after the load", async () => {
        const scan = await measure(["/closes"], { isDocumentAllowed: async (url) => !url.endsWith("/closed") });

        expect(
            scan.pages.map((page) => [page.role, page.state, page.state === "not-measured" ? page.reason : undefined, page.url.replace(origin, "")]),
        ).toStrictEqual([
            ["start", "measured", undefined, "/"],
            ["pinned", "not-measured", "page-not-read", "/closes"],
        ]);
    }, 120_000);

    it("says the time ran out, not that the page is slow, for a page the run's budget cut short", async () => {
        startMode = "hang";

        try {
            // About 10 s are left for the page, 3 of them kept for reading it: a load that never ends cannot finish in the 7 s that remain.
            const scan = await measure([], { budgetMs: 12_000 });

            expect(scan.pages.map((page) => [page.state, page.state === "not-measured" ? page.reason : undefined])).toStrictEqual([
                ["not-measured", "deadline"],
            ]);
        } finally {
            startMode = "page";
        }
    }, 30_000);
});
