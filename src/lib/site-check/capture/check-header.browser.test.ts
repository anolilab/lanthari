import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { createServer } from "node:http";

import type { Browser, BrowserContext } from "playwright-core";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { findLocalBrowser } from "@/lib/local-browser";
import { scanSample } from "@/lib/site-check/a11y/scan-site.server";
import { measurePerformance } from "@/lib/site-check/performance/measure-site.server";
import { createBrowserSource } from "@/lib/site-check/capture/browser-source";
import { CONTEXT_OPTIONS, guardedPage, openBrowser } from "@/lib/site-check/capture/browser-session";
import { captureState } from "@/lib/site-check/capture/capture-state";
import { createRequestGuard } from "@/lib/site-check/capture/guard";
import { CHECK_HEADER_NAME, CheckHeaderGrant, CheckHeaderSecret, withCheckHeader } from "@/lib/site-check/check-header";
import type { HttpScan } from "@/lib/site-check/http-types";
import { HTML_HEADERS } from "@/lib/site-check/rules/seo/fixtures";

/**
 * The check header in a real browser. Two servers on this machine answer for every host name: `a.localhost` is the verified site, `www.a.localhost` its twin, `b.localhost` another
 * host (the browser resolves `*.localhost` to this machine). The grant lists the origins of `a.localhost` and its twin on the first server's port, over http because the servers here
 * speak no TLS (the https-only rule has its own tests, `check-header.test.ts`). Each server records what each request carried; no real site is involved.
 */

const chromiumPath = findLocalBrowser();
const VALUE = "Tq3x_madeUpValueForTestsOnly-0123456789abcd";
const HEADER = CHECK_HEADER_NAME.toLowerCase();
const CODES = [301, 302, 307, 308] as const;

interface Hit {
    header: string | undefined;
    host: string;
    path: string;
}

const PAGE = (body = ""): string =>
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Page</title></head><body><h1>Page</h1><p>Some text.</p>${body}</body></html>`;

describe.skipIf(!chromiumPath)("the check header in the browser steps", () => {
    const hits: Hit[] = [];
    const servers: Server[] = [];
    let port = 0;
    let otherPort = 0;
    let browser: Browser;
    let context: BrowserContext;
    const isLoopbackName = (hostname: string): boolean => hostname.endsWith(".localhost");
    const check = createRequestGuard({ allow: isLoopbackName });

    const a = (path = "/", host = "a.localhost", at = port): string => `http://${host}:${String(at)}${path}`;
    const b = (path = "/"): string => `http://b.localhost:${String(port)}${path}`;
    const grantOf = (): CheckHeaderGrant =>
        new CheckHeaderGrant(new CheckHeaderSecret(VALUE), new Set([`http://a.localhost:${String(port)}`, `http://www.a.localhost:${String(port)}`]));
    const at = (host: string, path?: string): Hit[] => hits.filter((hit) => hit.host === host && (path === undefined || hit.path.split("?")[0] === path));

    const serve = (request: IncomingMessage, response: ServerResponse): void => {
        const url = new URL(request.url ?? "/", "http://placeholder.test");
        const header = request.headers[HEADER];

        hits.push({ header: typeof header === "string" ? header : undefined, host: request.headers.host ?? "", path: `${url.pathname}${url.search}` });

        const to = url.searchParams.get("to");

        if (request.method === "OPTIONS") {
            response.writeHead(204, { "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Origin": "*" }).end();

            return;
        }

        if (url.pathname === "/redir" && to !== null) {
            response.writeHead(Number(url.searchParams.get("code") ?? 302), { "Access-Control-Allow-Origin": "*", Location: to }).end();

            return;
        }

        if (url.pathname === "/script.js") {
            response.writeHead(200, { "Access-Control-Allow-Origin": "*", "Content-Type": "text/javascript" }).end("");

            return;
        }

        if (url.pathname === "/pixel.gif") {
            response.writeHead(200, { "Content-Type": "image/gif" }).end(Buffer.from("R0lGODlhAQABAAAAACw=", "base64"));

            return;
        }

        if (url.pathname === "/subresources") {
            // Every kind of request the page makes, each through a redirect to the address in `to`.
            const via = (path: string): string => `/redir?to=${encodeURIComponent(`${to ?? ""}${path}`)}&code=${url.searchParams.get("code") ?? "302"}`;

            response
                .writeHead(200, { "Content-Type": "text/html" })
                .end(
                    PAGE(
                        `<script src="${via("/script.js")}"></script><img src="${via("/pixel.gif")}" alt=""><script>fetch(${JSON.stringify(via("/fetched"))}, { mode: "no-cors" }).catch(function () {});var x = new XMLHttpRequest(); x.open("GET", ${JSON.stringify(via("/xhr"))}); x.send();</script>`,
                    ),
                );

            return;
        }

        if (url.pathname === "/direct") {
            response
                .writeHead(200, { "Content-Type": "text/html" })
                .end(
                    PAGE(
                        `<img src="${b("/pixel.gif")}" alt=""><script>fetch(${JSON.stringify(b("/fetched"))}, { mode: "no-cors" }).catch(function () {});</script><img src="${a("/pixel.gif", "www.a.localhost")}" alt="">`,
                    ),
                );

            return;
        }

        response.writeHead(200, { "Access-Control-Allow-Origin": "*", "Content-Type": "text/html" }).end(PAGE());
    };

    const listen = async (): Promise<number> => {
        const server = createServer(serve);

        servers.push(server);
        await new Promise<void>((resolve) => {
            server.listen(0, "127.0.0.1", resolve);
        });

        const address = server.address();

        if (!address || typeof address === "string") {
            throw new Error("The test server has no port.");
        }

        return address.port;
    };

    /** Opens a page of the check (both guards, as every browser step does) inside a check that carries the grant, and lets `work` drive it. */
    const visit = async (
        work: (page: Awaited<ReturnType<typeof guardedPage>>["guarded"]["page"]) => Promise<void>,
        grant: CheckHeaderGrant | "none" = grantOf(),
    ): Promise<void> => {
        await withCheckHeader(grant === "none" ? undefined : grant, async () => {
            const { guarded } = await guardedPage(context, check);

            await work(guarded.page);
        });
    };

    beforeAll(async () => {
        for (const name of ["ALL_PROXY", "all_proxy", "HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"]) {
            vi.stubEnv(name, "");
        }

        port = await listen();
        otherPort = await listen();

        const opened = await openBrowser(createBrowserSource({ env: {}, findBrowser: () => chromiumPath, isProd: false, timeoutMs: 25_000 }));

        if (opened === undefined) {
            throw new Error("No browser.");
        }

        browser = opened;
    }, 40_000);

    beforeEach(async () => {
        hits.length = 0;
        context = await browser.newContext(CONTEXT_OPTIONS);
    });

    afterAll(async () => {
        vi.unstubAllEnvs();
        await browser?.close();
        await Promise.all(servers.map(async (server) => new Promise<void>((resolve) => server.close(() => resolve()))));
    });

    it("sends the header to the verified host and to its www twin, for the page and for what it loads", async () => {
        await visit(async (page) => {
            await page.goto(a("/direct"), { waitUntil: "load" });
            await page.goto(a("/", "www.a.localhost"), { waitUntil: "load" });
        });

        expect(at(`a.localhost:${String(port)}`, "/direct")[0]?.header).toBe(VALUE);
        expect(at(`www.a.localhost:${String(port)}`, "/")[0]?.header).toBe(VALUE);
        // The image of the twin, asked for by the page of the site.
        expect(at(`www.a.localhost:${String(port)}`, "/pixel.gif")[0]?.header).toBe(VALUE);
    }, 30_000);

    it("sends the header to no other host: not for a direct request of the page, an image or a fetch", async () => {
        await visit(async (page) => {
            await page.goto(a("/direct"), { waitUntil: "load" });
        });

        // The fetch of the page may still be on its way when the load event comes.
        await expect
            .poll(
                () =>
                    at(`b.localhost:${String(port)}`)
                        .map(({ path }) => path)
                        .sort(),
                { timeout: 10_000 },
            )
            .toStrictEqual(["/fetched", "/pixel.gif"]);
        expect(at(`b.localhost:${String(port)}`).every(({ header }) => header === undefined)).toBe(true);
    }, 30_000);

    it("sends the header to no other host a navigation is redirected to, for every redirect status", async () => {
        for (const code of CODES) {
            hits.length = 0;
            // eslint-disable-next-line no-await-in-loop -- one status after the other: the server's record is read for each
            await visit(async (page) => {
                await page.goto(a(`/redir?to=${encodeURIComponent(b("/landed"))}&code=${String(code)}`), { waitUntil: "load" }).catch(() => undefined);
            });

            expect(at(`a.localhost:${String(port)}`, "/redir")[0]?.header, `the request for the site, ${String(code)}`).toBe(VALUE);
            expect(at(`b.localhost:${String(port)}`, "/landed")[0]?.header, `the hop to the other host, ${String(code)}`).toBeUndefined();
            expect(at(`b.localhost:${String(port)}`, "/landed").length).toBeGreaterThan(0);
        }
    }, 60_000);

    it("sends the header to no other host a subresource is redirected to, for every redirect status", async () => {
        for (const code of CODES) {
            hits.length = 0;
            // eslint-disable-next-line no-await-in-loop -- one status after the other: the server's record is read for each
            await visit(async (page) => {
                await page.goto(a(`/subresources?to=${encodeURIComponent(`http://b.localhost:${String(port)}`)}&code=${String(code)}`), { waitUntil: "load" });
            });

            // The fetch and the XHR of the page may still be on their way when the load event comes.
            // eslint-disable-next-line no-await-in-loop -- one status after the other
            await expect
                .poll(
                    () =>
                        at(`b.localhost:${String(port)}`)
                            .map(({ path }) => path)
                            .sort(),
                    { message: `what reached the other host, ${String(code)}`, timeout: 10_000 },
                )
                .toStrictEqual(["/fetched", "/pixel.gif", "/script.js", "/xhr"]);
            expect(
                at(`b.localhost:${String(port)}`).every(({ header }) => header === undefined),
                `the header at the other host, ${String(code)}`,
            ).toBe(true);
            // The first request of each, to the site, did carry it.
            expect(at(`a.localhost:${String(port)}`, "/redir").every(({ header }) => header === VALUE)).toBe(true);
        }
    }, 60_000);

    it("sends the header again when the redirect comes back to the site, and not on the way through the other host", async () => {
        await visit(async (page) => {
            const back = a("/final");
            const through = b(`/redir?to=${encodeURIComponent(back)}&code=307`);

            await page.goto(a(`/redir?to=${encodeURIComponent(through)}&code=302`), { waitUntil: "load" });
        });

        expect(at(`a.localhost:${String(port)}`, "/redir")[0]?.header).toBe(VALUE);
        expect(at(`b.localhost:${String(port)}`, "/redir")[0]?.header).toBeUndefined();
        expect(at(`a.localhost:${String(port)}`, "/final")[0]?.header).toBe(VALUE);
    }, 30_000);

    it("sends the header again for a subresource that returns to the site through another host", async () => {
        await visit(async (page) => {
            const back = a("/pixel.gif");
            const through = b(`/redir?to=${encodeURIComponent(back)}&code=302`);

            await page.goto(a(`/subresources?to=${encodeURIComponent(`http://b.localhost:${String(port)}`)}`), { waitUntil: "load" });
            await page.evaluate(async (url) => fetch(url, { mode: "no-cors" }).then(() => undefined), a(`/redir?to=${encodeURIComponent(through)}`));
        });

        const returned = at(`a.localhost:${String(port)}`, "/pixel.gif");

        expect(returned.length).toBeGreaterThan(0);
        expect(returned.every(({ header }) => header === VALUE)).toBe(true);
        expect(at(`b.localhost:${String(port)}`, "/redir").every(({ header }) => header === undefined)).toBe(true);
    }, 30_000);

    it("sends the header to the same host on another port no more than to another host", async () => {
        await visit(async (page) => {
            await page.goto(a("/", "a.localhost", otherPort), { waitUntil: "load" });
            await page.goto(a(`/redir?to=${encodeURIComponent(a("/landed", "a.localhost", otherPort))}`), { waitUntil: "load" });
        });

        expect(at(`a.localhost:${String(otherPort)}`).every(({ header }) => header === undefined)).toBe(true);
        expect(at(`a.localhost:${String(otherPort)}`, "/landed").length).toBe(1);
    }, 30_000);

    it("takes out a copy of the header a page sets for another host, and leaves cookies and the other headers of the request alone", async () => {
        await visit(async (page) => {
            await page.goto(a("/"), { waitUntil: "load" });
            await page.evaluate(
                async ([url, name]) => fetch(url as string, { headers: { [name as string]: "page-set-value" }, mode: "cors" }).then(() => undefined),
                [b("/with-copy"), CHECK_HEADER_NAME],
            );
        });

        const reached = at(`b.localhost:${String(port)}`, "/with-copy");

        expect(reached.length).toBeGreaterThan(0);
        expect(reached.every(({ header }) => header === undefined)).toBe(true);
    }, 30_000);

    it("sends no header when the check carries none: the same requests, none of them with it", async () => {
        await visit(async (page) => {
            await page.goto(a("/direct"), { waitUntil: "load" });
        }, "none");

        expect(hits.length).toBeGreaterThan(2);
        expect(hits.every(({ header }) => header === undefined)).toBe(true);
    }, 30_000);

    it("keeps the guard: an address that is not public is refused with the header session active, and nothing of it is sent there", async () => {
        const refused: string[] = [];

        await withCheckHeader(grantOf(), async () => {
            const { guarded } = await guardedPage(context, createRequestGuard({ allow: (hostname) => hostname === "a.localhost" }));

            guarded.page.on("requestfailed", (request) => refused.push(request.url()));
            await guarded.page.goto(a("/direct"), { waitUntil: "load" }).catch(() => undefined);
            await guarded.page.goto(b("/"), { waitUntil: "load" }).catch(() => undefined);
        });

        expect(at(`a.localhost:${String(port)}`, "/direct")[0]?.header).toBe(VALUE);
        // `b.localhost` is not public and not allowed here: the guard fails the request, so no server saw it.
        expect(at(`b.localhost:${String(port)}`)).toStrictEqual([]);
        expect(refused.some((url) => url.startsWith(`http://b.localhost:${String(port)}`))).toBe(true);
    }, 30_000);

    it("does not change the page as a visitor sees it: the same document, the same status", async () => {
        let status: number | undefined;

        await visit(async (page) => {
            status = (await page.goto(a("/"), { waitUntil: "load" }))?.status();
            expect(await page.title()).toBe("Page");
        });

        expect(status).toBe(200);
    }, 30_000);

    it("reaches the consent states: the document of a state carries the header for the site only", async () => {
        const source = createBrowserSource({ env: {}, findBrowser: () => chromiumPath, isProd: false, timeoutMs: 25_000 });

        await withCheckHeader(grantOf(), async () => {
            await captureState(a("/direct"), "none", { allow: isLoopbackName, budgetMs: 30_000, loadSettleMs: 200, settleMs: 200, source });
        });

        expect(at(`a.localhost:${String(port)}`, "/direct").length).toBeGreaterThan(0);
        expect(at(`a.localhost:${String(port)}`, "/direct").every(({ header }) => header === VALUE)).toBe(true);
        expect(at(`b.localhost:${String(port)}`).every(({ header }) => header === undefined)).toBe(true);
    }, 60_000);

    it("reaches the accessibility scan: the page it reads carries the header", async () => {
        const origin = a("");
        const load = async (): Promise<HttpScan> => ({
            origin,
            pages: [{ body: PAGE(), finalUrl: `${origin}/`, headers: { ...HTML_HEADERS }, role: "start", status: 200, url: `${origin}/` }],
        });
        const source = createBrowserSource({ env: {}, findBrowser: () => chromiumPath, isProd: false, timeoutMs: 25_000 });

        await withCheckHeader(grantOf(), async () => {
            await scanSample(origin, {}, { allow: isLoopbackName, budgetMs: 60_000, load, settleMs: 200, source });
        });

        expect(at(`a.localhost:${String(port)}`, "/").length).toBeGreaterThan(0);
        expect(at(`a.localhost:${String(port)}`).every(({ header }) => header === VALUE)).toBe(true);
    }, 90_000);

    it("reaches the page speed measurement: the page and what it loads from the site carry the header, an image from another host does not", async () => {
        const source = createBrowserSource({ env: {}, findBrowser: () => chromiumPath, isProd: false, timeoutMs: 25_000 });

        await withCheckHeader(grantOf(), async () => {
            const outcome = await measurePerformance(a(""), ["/direct"], { allow: isLoopbackName, budgetMs: 70_000, source });

            expect(outcome.ok).toBe(true);
        });

        expect(at(`a.localhost:${String(port)}`, "/direct").length).toBeGreaterThan(0);
        expect(at(`a.localhost:${String(port)}`, "/direct").every(({ header }) => header === VALUE)).toBe(true);
        expect(at(`www.a.localhost:${String(port)}`, "/pixel.gif").length).toBeGreaterThan(0);
        expect(at(`www.a.localhost:${String(port)}`, "/pixel.gif").every(({ header }) => header === VALUE)).toBe(true);
        expect(at(`b.localhost:${String(port)}`, "/pixel.gif").length).toBeGreaterThan(0);
        expect(at(`b.localhost:${String(port)}`).every(({ header }) => header === undefined)).toBe(true);
    }, 90_000);
});
