import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Resolver, Transport, TransportResponse } from "@/lib/site-check/fetch.server";
import { areaContext } from "@/lib/site-check/legal-area";
import type { Check, CheckInput } from "@/server/engine-server";
import {
    AFTER_BROWSER_RESERVE_MS,
    afterBrowserSteps,
    budgetsAfterBrowser,
    CHECK_LIMIT_MS,
    createEngineServer,
    defaultCheck,
    linkOptionsOf,
    parseInput,
    REPORT_RESERVE_MS,
} from "@/server/engine-server";
import { publicResolver } from "@/server/engine-fixture";

/** The registry lookup is replaced, so that no test reaches a real registry. */
const { lookupDomainExpiry } = vi.hoisted(() => {
    return { lookupDomainExpiry: vi.fn(async (host: string) => ({ domain: host, status: "no-date" as const })) };
});

vi.mock("@/lib/site-check/domain/expiry.server", () => {
    return { lookupDomainExpiry };
});

/** The input a body parses to; a body that does not parse is a mistake of the test. */
const inputOf = (body: unknown): CheckInput => {
    const input = parseInput(body);

    if (input === undefined) {
        throw new Error("the test body is not an input");
    }

    return input;
};

const check = vi.fn<Check>(async () => {
    return { report: { ok: "report" }, startLoaded: true };
});
const server = createEngineServer(check, { resolve: publicResolver });

/** The address the server listens on, once `beforeAll` started it on a free port. */
const base = (): string => {
    const address = server.address();

    if (typeof address !== "object" || address === null) {
        throw new Error("the engine server is not listening");
    }

    return `http://127.0.0.1:${String(address.port)}`;
};

const post = async (body: string): Promise<Response> => fetch(`${base()}/check`, { body, headers: { "content-type": "application/json" }, method: "POST" });

const statusOf = async (response: Promise<Response>): Promise<number> => {
    const { status } = await response;

    return status;
};

describe("the engine server", () => {
    beforeAll(async () => {
        await new Promise<void>((resolve) => {
            server.listen(0, "127.0.0.1", resolve);
        });
    });

    afterAll(async () => {
        await new Promise((resolve) => {
            server.close(resolve);
        });
    });

    it("answers the health check", async () => {
        const response = await fetch(`${base()}/health`);

        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toStrictEqual({ ok: true });
    });

    it("checks a public address with its pinned pages and returns the report", async () => {
        const response = await post(
            JSON.stringify({ budget: 60, locale: "de", pinned: ["/kontakt"], rotation: ["https://example.com/a"], url: "https://example.com/some/page" }),
        );

        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toMatchObject({ report: { ok: "report" }, startLoaded: true });
        expect(check).toHaveBeenLastCalledWith("https://example.com", {
            budget: 60,
            context: areaContext(),
            locale: "de",
            pinned: ["/kontakt"],
            rotation: ["https://example.com/a"],
            url: "https://example.com/some/page",
        });
    });

    it.each(["http://localhost", "http://127.0.0.1", "https://192.168.1.10", "http://intranet"])("refuses %s without checking it", async (url) => {
        check.mockClear();

        const response = await post(JSON.stringify({ url }));

        await expect(response.json()).resolves.toMatchObject({ refused: "checkUrl" });
        expect(check).not.toHaveBeenCalled();
    });

    it("rejects a body that is not a check request", async () => {
        await expect(statusOf(post("not json"))).resolves.toBe(400);
        await expect(statusOf(post(JSON.stringify({ pinned: "/a", url: "https://example.com" })))).resolves.toBe(400);
        await expect(statusOf(post("x".repeat(300 * 1024)))).resolves.toBe(400);
    });

    it("answers anything else with 404", async () => {
        await expect(statusOf(fetch(`${base()}/probe`, { method: "POST" }))).resolves.toBe(404);
    });

    it("hides an engine error behind its name", async () => {
        check.mockRejectedValueOnce(new TypeError("page content"));

        const response = await post(JSON.stringify({ url: "https://example.com" }));

        expect(response.status).toBe(500);
        await expect(response.json()).resolves.toStrictEqual({ error: "engine_error", name: "TypeError" });
    });

    it("hands the tabs of a request to the check, and answers a request with too many with 400", async () => {
        check.mockClear();

        await post(JSON.stringify({ tabs: 2, url: "https://example.com" }));
        expect(check.mock.calls[0]?.[1]).toMatchObject({ tabs: 2 });

        await expect(statusOf(post(JSON.stringify({ tabs: 9, url: "https://example.com" })))).resolves.toBe(400);
    });
});

describe(parseInput, () => {
    it("caps the pinned list and the path length", () => {
        expect(parseInput({ pinned: Array.from({ length: 21 }, (_, index) => `/${String(index)}`), url: "https://example.com" })).toBeUndefined();
        expect(parseInput({ pinned: [`/${"a".repeat(2048)}`], url: "https://example.com" })).toBeUndefined();
        expect(parseInput({ url: "https://example.com" })).toStrictEqual({
            budget: undefined,
            context: areaContext(),
            locale: "en",
            pinned: [],
            rotation: [],
            url: "https://example.com",
        });
    });

    it("takes a budget from 1 to 150 and at most 150 rotation addresses of at most 1,024 characters", () => {
        const url = "https://example.com";

        expect(parseInput({ budget: 150, url })).toMatchObject({ budget: 150 });
        expect(parseInput({ budget: 0, url })).toBeUndefined();
        expect(parseInput({ budget: 151, url })).toBeUndefined();
        expect(parseInput({ budget: 1.5, url })).toBeUndefined();
        expect(parseInput({ budget: "60", url })).toBeUndefined();
        expect(parseInput({ rotation: Array.from({ length: 150 }, (_, index) => `${url}/${String(index)}`), url })).toBeDefined();
        expect(parseInput({ rotation: Array.from({ length: 151 }, (_, index) => `${url}/${String(index)}`), url })).toBeUndefined();
        expect(parseInput({ rotation: [`${url}/${"a".repeat(1024)}`], url })).toBeUndefined();
        expect(parseInput({ rotation: [1], url })).toBeUndefined();
    });
});

describe("parseInput and the tabs of the accessibility scan", () => {
    const url = "https://example.com";

    it("takes 1 to 3 tabs, and leaves the input as it was without them", () => {
        expect(parseInput({ tabs: 3, url })).toMatchObject({ tabs: 3 });
        expect(parseInput({ tabs: 1, url })).toMatchObject({ tabs: 1 });
        expect(parseInput({ url })).not.toHaveProperty("tabs");
    });

    it.each([0, 4, 1.5, -1, "3", null, Number.NaN])("refuses %j tabs", (tabs) => {
        expect(parseInput({ tabs, url })).toBeUndefined();
    });
});

describe("parseInput and the pictures of the accessibility scan", () => {
    const url = "https://example.com";

    it("takes a request for them, and leaves the input as it was without one or with `false`", () => {
        expect(parseInput({ screenshots: true, url })).toMatchObject({ screenshots: true });
        expect(parseInput({ screenshots: false, url })).not.toHaveProperty("screenshots");
        expect(parseInput({ url })).not.toHaveProperty("screenshots");
    });

    it.each(["true", 1, null, {}])("refuses %j as the request", (screenshots) => {
        expect(parseInput({ screenshots, url })).toBeUndefined();
    });
});

describe("parseInput and the links the service knows", () => {
    const url = "https://example.com";
    const known = { broken: { problem: "status", status: 404 }, pages: ["https://example.com/"], url: "https://example.com/a" };

    it("takes the window and the known addresses, and leaves them out of the input when none are sent", () => {
        expect(parseInput({ links: { isKnownCut: false, known: [known], window: ["https://example.com/a"] }, url })).toMatchObject({
            links: { isKnownCut: false, known: [known], window: ["https://example.com/a"] },
        });
        expect(parseInput({ url })).not.toHaveProperty("links");
    });

    it("refuses what does not have the shape, and more than it can hold", () => {
        const links = (extra: { isKnownCut?: string; known?: unknown[]; window?: string[] }) => {
            return { links: { isKnownCut: false, known: [], window: [], ...extra }, url };
        };

        expect(parseInput(links({ isKnownCut: "no" }))).toBeUndefined();
        expect(parseInput(links({ window: ["ftp://example.com/a"] }))).toBeUndefined();
        expect(parseInput(links({ window: Array.from({ length: 301 }, (_, index) => `${url}/${String(index)}`) }))).toBeUndefined();
        expect(
            parseInput(
                links({
                    known: Array.from({ length: 801 }, (_, index) => {
                        return { pages: [], url: `${url}/${String(index)}` };
                    }),
                }),
            ),
        ).toBeUndefined();
        expect(parseInput(links({ known: [{ ...known, pages: ["a", "b", "c", "d"] }] }))).toBeUndefined();
        expect(parseInput(links({ known: [{ ...known, broken: { problem: "weird" } }] }))).toBeUndefined();
        expect(parseInput(links({ known: [{ ...known, pages: [`https://example.com/${"p".repeat(512)}`] }] }))).toBeUndefined();
    });
});

describe(linkOptionsOf, () => {
    it("runs the link check only for a request that carries the links the service knows, so the one-time free check, which sends none, never does", () => {
        const input = inputOf({ url: "https://example.com" });
        const withLinks = inputOf({ links: { isKnownCut: false, known: [], window: [] }, url: "https://example.com" });

        expect(linkOptionsOf(input, 10)).toBeUndefined();
        expect(linkOptionsOf(withLinks, 10)).toStrictEqual({ rotation: { isKnownCut: false, known: [], window: [] }, until: 10 });
    });
});

describe("the registry lookup of the domain", () => {
    const withLinks = { links: { isKnownCut: false, known: [], window: [] }, url: "https://example.test" };

    it("is made only for a request that carries the service's links, so the one-time free check, which sends none, asks no registry", async () => {
        vi.stubEnv("ENGINE_BROWSER", "0");

        lookupDomainExpiry.mockClear();

        try {
            await defaultCheck("https://example.test", inputOf({ url: "https://example.test" }));

            expect(lookupDomainExpiry).not.toHaveBeenCalled();

            await defaultCheck("https://example.test", inputOf(withLinks));

            expect(lookupDomainExpiry.mock.calls).toStrictEqual([["example.test"]]);
        } finally {
            vi.unstubAllEnvs();
        }
    }, 60_000);
});

describe("the time a check takes after the browser steps", () => {
    const FREE_OF_BROWSER = CHECK_LIMIT_MS - AFTER_BROWSER_RESERVE_MS;

    it("leaves room for the page loads, the link check, the shop pages and the report, however long the browser steps took, so that the run ends inside the service's 120 seconds", () => {
        for (let elapsed = 0; elapsed <= CHECK_LIMIT_MS; elapsed += 1000) {
            const budgets = budgetsAfterBrowser(0, elapsed);
            const scanEnds = elapsed + budgets.scanMs;
            const linkEnds = Math.max(scanEnds, budgets.linkUntil);
            const shopEnds = linkEnds + budgets.shopMs;

            expect(shopEnds + REPORT_RESERVE_MS, `after ${String(elapsed)} ms`).toBeLessThanOrEqual(Math.max(CHECK_LIMIT_MS, elapsed + REPORT_RESERVE_MS));
            expect(budgets.scanMs).toBeLessThanOrEqual(20_000);
            expect(budgets.shopMs).toBeLessThanOrEqual(15_000);
        }
    });

    it("gives the page loads, the link check and the shop pages their full time when the browser steps leave what the reserve keeps", () => {
        const budgets = budgetsAfterBrowser(0, FREE_OF_BROWSER);

        expect(budgets).toMatchObject({ scanMs: 20_000, shopMs: 15_000 });
        expect(budgets.linkUntil - (FREE_OF_BROWSER + budgets.scanMs)).toBeGreaterThanOrEqual(10_000);
    });

    it("keeps the link check from running into the time the shop pages and the report need", () => {
        expect(budgetsAfterBrowser(0, 0).linkUntil).toBe(CHECK_LIMIT_MS - REPORT_RESERVE_MS - 15_000);
    });
});

describe(afterBrowserSteps, () => {
    const shopStart = `<!doctype html><html lang="de"><head><title>Shop</title></head><body><h1>Shop</h1><a href="/warenkorb">Warenkorb</a><a href="/kasse">Kasse</a><a href="/produkt/stuhl">Stuhl</a><a href="https://far.test/x">fern</a></body></html>`;

    it("ends inside the 120 seconds when the browser steps took 110 of them, with a shop whose pages never answer and links to check", async () => {
        const hanging: Transport = async (request) => {
            if (request.url.pathname === "/") {
                return {
                    body: (async function* body() {
                        yield Buffer.from(shopStart);
                    })(),
                    headers: { "content-type": "text/html; charset=utf-8" },
                    status: 200,
                };
            }

            if (request.url.pathname === "/robots.txt") {
                return {
                    body: (async function* none() {
                        yield Buffer.from("");
                    })(),
                    headers: {},
                    status: 404,
                };
            }

            return new Promise<TransportResponse>((_resolve, reject) => {
                request.signal.addEventListener("abort", () => {
                    reject(request.signal.reason instanceof Error ? request.signal.reason : new Error("aborted"));
                });
            });
        };
        const resolve: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];
        const requested = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
        const startedAt = Date.now() - 110_000;

        try {
            const input = inputOf({ links: { isKnownCut: false, known: [], window: [] }, url: "https://example.test" });

            await afterBrowserSteps("https://example.test", input, startedAt, { skipped: {}, tickets: {} }, { resolve, transport: hanging });
        } finally {
            requested.mockRestore();
        }

        expect(Date.now()).toBeLessThanOrEqual(startedAt + CHECK_LIMIT_MS - REPORT_RESERVE_MS + 500);
    }, 30_000);

    it("gives the page speed step no time, and no wait, when the browser steps took what the reserve keeps for the rest", async () => {
        const { measurePerformance } = await import("@/lib/site-check/performance/measure-site.server");
        const startedAt = Date.now();
        const outcome = await measurePerformance("https://example.test", [], { budgetMs: -5000 });

        expect(outcome).toMatchObject({ ok: true, scan: { pages: [{ reason: "deadline", state: "not-measured" }] } });
        expect(Date.now() - startedAt).toBeLessThan(3000);
    });
});
