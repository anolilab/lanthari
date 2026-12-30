import type { BrowserContext, CDPSession, Page, Request, Route } from "playwright-core";
import { describe, expect, it, vi } from "vitest";

import { createRequestGuard, guardContext, guardHops } from "@/lib/site-check/capture/guard";
import { CHECK_HEADER_NAME, CheckHeaderSecret, grantFor } from "@/lib/site-check/check-header";

/** The protocol session of a page that the test drives by hand: what the guard sent for each paused request, and the header lists it gave. */

const VALUE = "Tq3x_madeUpValueForTestsOnly-0123456789abcd";
const grant = grantFor(new CheckHeaderSecret(VALUE), "https://example.test");

interface Sent {
    headers?: { name: string; value: string }[];
    method: string;
    reason?: string;
    requestId: string;
}

const PUBLIC = createRequestGuard({ resolve: async () => [{ address: "93.184.216.34" }] });

const pagesession = async (
    options: { checkHeader?: typeof grant; failHeaders?: boolean; onRefused?: () => void } = {},
): Promise<{ ask: (url: string, headers?: Record<string, string>) => Promise<Sent> }> => {
    let paused: ((event: unknown) => void) | undefined;
    const sent: Sent[] = [];
    const session = {
        on: vi.fn((event: string, handler: (event: unknown) => void) => {
            if (event === "Fetch.requestPaused") {
                paused = handler;
            }
        }),
        send: vi.fn(async (method: string, parameters?: { errorReason?: string; headers?: { name: string; value: string }[]; requestId?: string }) => {
            if (method === "Fetch.continueRequest" || method === "Fetch.failRequest") {
                // The browser refuses any list we give it, for whatever reason (a header it does not allow, not only ours): only a bare continue goes through.
                const isFailing = options.failHeaders === true && method === "Fetch.continueRequest" && parameters?.headers !== undefined;

                if (isFailing) {
                    throw new Error("Invalid header");
                }

                sent.push({
                    ...(parameters?.headers !== undefined && { headers: parameters.headers }),
                    method,
                    ...(parameters?.errorReason !== undefined && { reason: parameters.errorReason }),
                    requestId: parameters?.requestId ?? "",
                });
            }

            return method === "Target.getTargetInfo" ? { targetInfo: { browserContextId: "ctx" } } : {};
        }),
    } as unknown as CDPSession;
    const context = {
        addInitScript: vi.fn(),
        browser: () => ({ newBrowserCDPSession: async () => session }),
        newCDPSession: async () => session,
    } as unknown as BrowserContext;

    await guardHops(context, {} as Page, PUBLIC, { onRefused: options.onRefused ?? vi.fn() }, { checkHeader: options.checkHeader });

    let id = 0;

    return {
        ask: async (url, headers = { accept: "*/*" }) => {
            id += 1;
            paused?.({ request: { headers, url }, requestId: String(id), resourceType: "Document" });
            await vi.waitFor(() => {
                expect(sent.some((entry) => entry.requestId === String(id))).toBe(true);
            });

            return sent.filter((entry) => entry.requestId === String(id)).at(-1) as Sent;
        },
    };
};

const valueIn = (sent: Sent): string | undefined => sent.headers?.find(({ name }) => name === CHECK_HEADER_NAME)?.value;

describe("the protocol guard of a page that carries the check header", () => {
    it("adds the header to a request for the verified host and keeps the headers the request had", async () => {
        const page = await pagesession({ checkHeader: grant });
        const answer = await page.ask("https://example.test/", { accept: "text/html", cookie: "a=b" });

        expect(answer.method).toBe("Fetch.continueRequest");
        expect(answer.headers).toStrictEqual([
            { name: "accept", value: "text/html" },
            { name: "cookie", value: "a=b" },
            { name: CHECK_HEADER_NAME, value: VALUE },
        ]);
    });

    it("decides each hop of a redirect from its own address: the site, another host, back to the site", async () => {
        const page = await pagesession({ checkHeader: grant });

        expect(valueIn(await page.ask("https://example.test/start"))).toBe(VALUE);
        // The hop to another host: a request of its own, with the headers the browser gives it, and none of ours.
        const hop = await page.ask("https://other.test/middle");

        expect(hop.headers).toBeUndefined();
        expect(valueIn(await page.ask("https://www.example.test/back"))).toBe(VALUE);
    });

    it("gives a request for another host no header, a script or an image included", async () => {
        const page = await pagesession({ checkHeader: grant });

        for (const url of [
            "https://other.test/",
            "https://cdn.example.test/lib.js",
            "https://alice.netlify.app/",
            "http://example.test/",
            "https://example.test:8443/",
        ]) {
            // eslint-disable-next-line no-await-in-loop -- one request after the other, as a page asks
            const answer = await page.ask(url);

            expect(valueIn(answer)).toBeUndefined();
            expect(answer.headers).toBeUndefined();
        }
    });

    it("takes a copy of the header out of a request for another host, whatever its case", async () => {
        const page = await pagesession({ checkHeader: grant });
        const answer = await page.ask("https://other.test/", { accept: "*/*", "X-LANTHARI-CHECK": "set-by-the-page" });

        expect(answer.headers).toStrictEqual([{ name: "accept", value: "*/*" }]);
    });

    it("sends the header once to the site, with the copy a page set replaced", async () => {
        const page = await pagesession({ checkHeader: grant });
        const answer = await page.ask("https://example.test/", { accept: "*/*", "x-lanthari-check": "set-by-the-page" });

        expect(answer.headers?.filter(({ name }) => name.toLowerCase() === "x-lanthari-check")).toStrictEqual([{ name: CHECK_HEADER_NAME, value: VALUE }]);
    });

    it("continues the request as the browser made it when the browser refuses the changed list, whatever the reason: never left paused, never sent with the header", async () => {
        const page = await pagesession({ checkHeader: grant, failHeaders: true });

        for (const [url, headers] of [
            ["https://example.test/", { accept: "*/*" }],
            ["https://other.test/", { accept: "*/*", "x-lanthari-check": "page-set" }],
        ] as const) {
            // eslint-disable-next-line no-await-in-loop -- one request after the other, as a page asks
            const answer = await page.ask(url, { ...headers });

            expect(answer).toStrictEqual({ method: "Fetch.continueRequest", requestId: answer.requestId });
        }
    });

    it("still refuses an address that is not public, with the session active and the address the site's own", async () => {
        const refused = vi.fn();
        const isPrivate = createRequestGuard({ resolve: async () => [{ address: "10.0.0.5" }] });
        let paused: ((event: unknown) => void) | undefined;
        const sent: string[] = [];
        const session = {
            on: vi.fn((event: string, handler: (event: unknown) => void) => {
                if (event === "Fetch.requestPaused") {
                    paused = handler;
                }
            }),
            send: vi.fn(async (method: string) => {
                sent.push(method);

                return method === "Target.getTargetInfo" ? { targetInfo: { browserContextId: "ctx" } } : {};
            }),
        } as unknown as CDPSession;
        const context = {
            addInitScript: vi.fn(),
            browser: () => ({ newBrowserCDPSession: async () => session }),
            newCDPSession: async () => session,
        } as unknown as BrowserContext;

        await guardHops(context, {} as Page, isPrivate, { onRefused: refused }, { checkHeader: grant });
        paused?.({ request: { headers: { accept: "*/*" }, url: "https://example.test/" }, requestId: "1", resourceType: "Document" });
        await vi.waitFor(() => {
            expect(sent).toContain("Fetch.failRequest");
        });

        expect(sent).not.toContain("Fetch.continueRequest");
        expect(refused).toHaveBeenCalledOnce();
        expect(JSON.stringify(refused.mock.calls)).not.toContain(VALUE);
    });

    it("continues a request as it always did when there is no header to give", async () => {
        const page = await pagesession();
        const answer = await page.ask("https://example.test/", { accept: "*/*", "x-lanthari-check": "set-by-the-page" });

        expect(answer).toStrictEqual({ method: "Fetch.continueRequest", requestId: "1" });
    });
});

describe("the context route of a check that carries the header", () => {
    it("continues every request it allows as it is: no header of its own, which a browser driver would carry over every redirect", async () => {
        let handler: ((route: Route) => Promise<void>) | undefined;
        const context = {
            addInitScript: vi.fn(),
            route: vi.fn(async (_pattern: string, run: (route: Route) => Promise<void>) => {
                handler = run;
            }),
            routeWebSocket: vi.fn(),
        } as unknown as BrowserContext;
        const frame = { page: (): unknown => page };
        const page = { mainFrame: () => frame } as unknown as Page;
        const continues = vi.fn();
        const request = { frame: () => frame, resourceType: () => "document", url: () => "https://example.test/" } as unknown as Request;

        await guardContext(context, page, async () => true, { onRefused: vi.fn() });
        await handler?.({ abort: vi.fn(), continue: continues, request: () => request } as unknown as Route);

        expect(continues).toHaveBeenCalledOnce();
        expect(continues).toHaveBeenCalledWith();
    });
});
