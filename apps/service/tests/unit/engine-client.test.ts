import { readFileSync } from "node:fs";
import type { Server } from "node:http";
import { createServer } from "node:http";

import { describe, expect, it } from "vitest";

import { callEngineAccessibility, callEngineDeliver, callEngineLoginTest, callHttpEngine, parseInventory, signEngineLength, signEngineRequest } from "../../lunora/lib/engine";
import type { Fetch } from "../../lunora/lib/engine";
import { report as reportOf } from "../support/report";

const answering = (body: unknown): Fetch => async () => Response.json(body);
const CREDENTIALS = { loginUrl: "https://example.de/login", password: "Pw-CLIENT-TEST-4f1a-secret", successCheck: { kind: "url-prefix" as const, value: "/konto" }, username: "tester@example.com" };

const listening = async (handler: Parameters<typeof createServer>[1]): Promise<Server> => {
    const server = createServer(handler);

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

    return server;
};

const portOf = (server: Server): number => {
    const address = server.address();

    return typeof address === "object" && address !== null ? address.port : 0;
};

const input = { budget: 60, locale: "de" as const, origin: "https://example.de", pinned: ["/kontakt"], rotation: ["https://example.de/a"] };

describe(callHttpEngine, () => {
    it("fails a check whose start page did not load, instead of storing a report of nothing", async () => {
        await expect(callHttpEngine(answering({ ms: 10, report: { findings: [] }, startLoaded: false }), "http://engine", input)).rejects.toMatchObject({ code: "site_unreachable" });
    });

    it("takes the report of an address that leads to another website as the answer: it holds the row that names the host, and is no failure", async () => {
        const output = await callHttpEngine(answering({ elsewhere: "signin.other.test", ms: 10, report: reportOf(), startLoaded: false }), "http://engine", input);

        expect(output.report.findings).toStrictEqual(reportOf().findings);
    });

    it("still fails a check whose start page did not load when the answer names no host it led to", async () => {
        await expect(callHttpEngine(answering({ elsewhere: 7, ms: 10, report: reportOf(), startLoaded: false }), "http://engine", input)).rejects.toMatchObject({ code: "site_unreachable" });
    });

    describe("the probe of fixed paths", () => {
        const sentBodies = async (extra: Record<string, unknown>): Promise<unknown[]> => {
            const sent: unknown[] = [];
            const recording: Fetch = async (_url, init) => {
                sent.push(JSON.parse(String(init?.body)));

                return Response.json({ refused: "checkUrl" });
            };

            await expect(callHttpEngine(recording, "http://engine", { ...input, ...extra })).rejects.toMatchObject({ code: "engine_refused" });

            return sent;
        };

        it("is asked for with true and in no other request", async () => {
            expect(await sentBodies({ exposedFiles: true })).toMatchObject([{ exposedFiles: true }]);
            expect((await sentBodies({}))[0]).not.toHaveProperty("exposedFiles");
            expect((await sentBodies({ exposedFiles: false }))[0]).not.toHaveProperty("exposedFiles");
        });

        it("is never asked for by the free check's call (the verified site's call is tested in exposed-files-gate.test.ts)", () => {
            const free = readFileSync(new URL("../../lunora/http.ts", import.meta.url), "utf8");

            expect(free).not.toContain("exposedFiles");
            expect(free).toContain("respectRobots: true");
        });
    });

    describe("a check that must follow the site's robots.txt", () => {
        const free = { ...input, respectRobots: true as const };
        const sentBodies = async (extra: Record<string, unknown>): Promise<unknown[]> => {
            const sent: unknown[] = [];
            const recording: Fetch = async (_url, init) => {
                sent.push(JSON.parse(String(init?.body)));

                return Response.json({ refused: "checkUrl" });
            };

            await expect(callHttpEngine(recording, "http://engine", { ...input, ...extra })).rejects.toMatchObject({ code: "engine_refused" });

            return sent;
        };

        it("sends the flag when asked, and leaves it out of every other request", async () => {
            expect(await sentBodies({ respectRobots: true })).toMatchObject([{ respectRobots: true }]);
            expect((await sentBodies({}))[0]).not.toHaveProperty("respectRobots");
        });

        it("takes an answer that says it followed the file", async () => {
            const output = await callHttpEngine(answering({ ms: 10, report: reportOf(), robotsApplied: true, startLoaded: true }), "http://engine", free);

            expect(output.report.findings).toStrictEqual(reportOf().findings);
        });

        it("never takes an answer without that echo, as from an engine that does not know the flag: it is an engine that is not available", async () => {
            await expect(callHttpEngine(answering({ ms: 10, report: reportOf(), startLoaded: true }), "http://engine", free)).rejects.toMatchObject({ code: "engine_unavailable" });
            await expect(callHttpEngine(answering({ ms: 10, report: reportOf(), robotsApplied: "yes", startLoaded: true }), "http://engine", free)).rejects.toMatchObject({ code: "engine_unavailable" });
        });

        it.each([
            ["disallowed", "robots_blocked"],
            ["unreadable", "robots_unreadable"],
        ])("says %s as %s, and not as site_unreachable, for a site the file closes or a file that cannot be read", async (reason, code) => {
            await expect(callHttpEngine(answering({ robotsApplied: true, robotsBlocked: reason }), "http://engine", free)).rejects.toMatchObject({ code });
        });

        it("does not read a reason it does not know as a closed site", async () => {
            await expect(callHttpEngine(answering({ robotsApplied: true, robotsBlocked: "other" }), "http://engine", free)).rejects.toMatchObject({ code: "engine_bad_response" });
        });

        it("does not read the answer of a check that did not ask for the file as one that is closed", async () => {
            await expect(callHttpEngine(answering({ robotsApplied: true, robotsBlocked: "disallowed" }), "http://engine", input)).rejects.toMatchObject({ code: "engine_bad_response" });
        });
    });

    it("sends the pinned pages, the budget and the rotation along", async () => {
        let sent: unknown;
        const recording: Fetch = async (_url, init) => {
            sent = JSON.parse(String(init?.body));

            return Response.json({ refused: "checkUrl" });
        };

        await expect(callHttpEngine(recording, "http://engine", input)).rejects.toMatchObject({ code: "engine_refused" });
        expect(sent).toStrictEqual({ budget: 60, locale: "de", pinned: ["/kontakt"], rotation: ["https://example.de/a"], url: "https://example.de" });
    });

    it("sends the legal page addresses the owner named, and leaves them out when none is set", async () => {
        const sent: unknown[] = [];
        const recording: Fetch = async (_url, init) => {
            sent.push(JSON.parse(String(init?.body)));

            return Response.json({ refused: "checkUrl" });
        };

        await expect(callHttpEngine(recording, "http://engine", { ...input, legalPageUrls: { privacy: "/datenschutz" } })).rejects.toMatchObject({
            code: "engine_refused",
        });
        await expect(callHttpEngine(recording, "http://engine", input)).rejects.toMatchObject({ code: "engine_refused" });
        expect(sent).toMatchObject([{ legalPageUrls: { privacy: "/datenschutz" } }, {}]);
        expect(sent[1]).not.toHaveProperty("legalPageUrls");
    });

    it("reads that the engine's login step ran and gave no answer, apart from an answer of unavailable and from no answer about the login", async () => {
        const read = async (login: unknown) => callHttpEngine(answering({ login, ms: 10, report: reportOf(), startLoaded: true }), "http://engine", input);

        await expect(read({ outcome: "unavailable", timedOut: true })).resolves.toMatchObject({ login: "unavailable", loginTimedOut: true });
        await expect(read({ outcome: "unavailable" })).resolves.not.toHaveProperty("loginTimedOut");
        await expect(read({ outcome: "wrong-credentials", timedOut: true })).resolves.not.toHaveProperty("loginTimedOut");
        await expect(read(undefined)).resolves.not.toHaveProperty("loginTimedOut");
    });

    it("never follows a redirect from the engine: the signed request and a login in its body go to the engine alone", async () => {
        const hits: string[] = [];
        const elsewhere = await listening((request, response) => {
            hits.push(`${request.method ?? ""} ${request.url ?? ""}`);
            response.end(JSON.stringify({ report: reportOf(), startLoaded: true }));
        });
        const engine = await listening((_request, response) => {
            response.writeHead(307, { location: `http://127.0.0.1:${String(portOf(elsewhere))}/check` });
            response.end();
        });

        try {
            await expect(callHttpEngine(globalThis.fetch, `http://127.0.0.1:${String(portOf(engine))}`, input, "a-secret")).rejects.toMatchObject({ code: "engine_unavailable" });
            await expect(callEngineLoginTest(globalThis.fetch, `http://127.0.0.1:${String(portOf(engine))}`, { credentials: CREDENTIALS, url: "https://example.de" }, "a-secret")).resolves.toBe("unavailable");
            expect(hits).toStrictEqual([]);
        } finally {
            await Promise.all([engine, elsewhere].map(async (server) => new Promise((resolve) => server.close(resolve))));
        }
    });

    it("tells a call that ran out of time from an engine that could not be reached", async () => {
        const timedOut: Fetch = async () => {
            throw new DOMException("The operation timed out.", "TimeoutError");
        };
        const down: Fetch = async () => {
            throw new TypeError("fetch failed");
        };

        await expect(callHttpEngine(timedOut, "http://engine.test", input, "a-secret")).rejects.toMatchObject({ code: "engine_timeout" });
        await expect(callHttpEngine(down, "http://engine.test", input, "a-secret")).rejects.toMatchObject({ code: "engine_unavailable" });
    });

    it("asks for the redirect mode the Workers runtime accepts: it throws on `error`, which Node takes, so every check would fail as engine_unavailable", async () => {
        const modes: (RequestRedirect | undefined)[] = [];
        const recording: Fetch = async (_url, init) => {
            modes.push(init?.redirect);

            return Response.json({ refused: "checkUrl" });
        };

        await expect(callHttpEngine(recording, "http://engine", input)).rejects.toMatchObject({ code: "engine_refused" });
        await callEngineLoginTest(recording, "http://engine", { credentials: CREDENTIALS, url: "https://example.de" }, "a-secret");
        expect(modes).toStrictEqual(["manual", "manual"]);
    });

    it("signs the request body with the secret: the shared vector the engine verifies (`src/server/engine-auth.test.ts`)", async () => {
        await expect(signEngineRequest("test-engine-secret", "1760000000000", JSON.stringify({ locale: "de", url: "https://example.com" }))).resolves.toBe(
            "v1=cd4be0224dc258791c6e1048d7c2cfecfaa1febaf0a8cebbcc095000c1145102",
        );
    });

    it("sends a timestamp and a signature of exactly the body it sends when a secret is set, and neither without one", async () => {
        const seen: { body: string; headers: Record<string, string> }[] = [];
        const recording: Fetch = async (_url, init) => {
            seen.push({ body: String(init?.body), headers: init?.headers as Record<string, string> });

            return Response.json({ refused: "checkUrl" });
        };

        await expect(callHttpEngine(recording, "http://engine", input, "a-secret")).rejects.toMatchObject({ code: "engine_refused" });
        await expect(callHttpEngine(recording, "http://engine", input, "")).rejects.toMatchObject({ code: "engine_refused" });
        await expect(callHttpEngine(recording, "http://engine", input)).rejects.toMatchObject({ code: "engine_refused" });

        const [withSecret, emptySecret, noSecret] = seen;
        const timestamp = withSecret?.headers["x-engine-timestamp"] ?? "";

        expect(timestamp).toMatch(/^\d{1,15}$/);
        expect(Math.abs(Date.now() - Number(timestamp))).toBeLessThan(60_000);
        expect(withSecret?.headers["x-engine-signature"]).toBe(await signEngineRequest("a-secret", timestamp, withSecret?.body ?? ""));
        expect(withSecret?.headers["content-type"]).toBe("application/json");
        expect(Object.keys(emptySecret?.headers ?? {})).toStrictEqual(["content-type"]);
        expect(Object.keys(noSecret?.headers ?? {})).toStrictEqual(["content-type"]);
    });

    it("signs the declared length with the shared vector the engine verifies (`src/server/engine-auth.test.ts`): bytes, not characters", async () => {
        const body = JSON.stringify({ locale: "de", note: "Größe – 日本", url: "https://bücher.example" });

        expect(body.length).toBe(66);
        expect(new TextEncoder().encode(body).byteLength).toBe(75);
        await expect(signEngineRequest("test-engine-secret", "1760000000000", body)).resolves.toBe("v1=0614da68976893823ab694200ee42afdc9f8ecf6af85250469faedf58dc49343");
        await expect(signEngineLength("test-engine-secret", "1760000000000", 75)).resolves.toBe("v1l=594099e5212083e981c71a6d8fb2e2accea32542aa4a7d526c3956bfb132a19d");
    });

    it("sends the body's length in bytes with its own signature on every request to the engine, next to the signature an engine from before it verifies", async () => {
        const seen: { body: string; headers: Record<string, string>; path: string }[] = [];
        const recording: Fetch = async (url, init) => {
            seen.push({ body: String(init?.body), headers: init?.headers as Record<string, string>, path: new URL(url).pathname });

            return Response.json({ attempted: [], pages: [], refused: "checkUrl", status: 200 });
        };
        // Characters of more than one byte, so a length of characters would not match.
        const origin = "https://bücher.example";

        await callHttpEngine(recording, "http://engine", { ...input, origin }, "a-secret").catch(() => undefined);
        await callEngineAccessibility(recording, "http://engine", { origin, pages: [`${origin}/größe`] }, "a-secret");
        await callEngineLoginTest(recording, "http://engine", { credentials: CREDENTIALS, url: origin }, "a-secret");
        await callEngineDeliver(recording, "http://engine", { body: "Größe – 日本", headers: {}, url: "https://hooks.example/x" }, "a-secret");

        expect(seen.map((request) => request.path)).toStrictEqual(["/check", "/accessibility", "/login-test", "/deliver"]);

        for (const request of seen) {
            const timestamp = request.headers["x-engine-timestamp"] ?? "";
            const length = new TextEncoder().encode(request.body).byteLength;

            expect(request.body.length, request.path).toBeLessThan(length);
            expect(request.headers["x-engine-body-length"], request.path).toBe(String(length));
            expect(request.headers["x-engine-length-signature"], request.path).toBe(await signEngineLength("a-secret", timestamp, length));
            expect(request.headers["x-engine-signature"], request.path).toBe(await signEngineRequest("a-secret", timestamp, request.body));
        }
    });

    it("reads the page list the engine returns, and says it is cut when it had to leave an entry out", () => {
        const good = { attempted: ["https://example.de/", "https://example.de/x"], judged: ["https://example.de/"], read: ["https://example.de/"], source: "sitemap", truncated: false, urls: [{ lastmod: "2026-12-01", section: "/", url: "https://example.de/" }, { section: "/blog/:id", url: "https://example.de/blog/1" }] };

        expect(parseInventory(good)).toStrictEqual({
            attempted: ["https://example.de/", "https://example.de/x"],
            judged: ["https://example.de/"],
            read: ["https://example.de/"],
            ruleJudged: {},
            source: "sitemap",
            truncated: false,
            urls: [{ lastmod: "2026-12-01", section: "/", url: "https://example.de/" }, { section: "/blog/:id", url: "https://example.de/blog/1" }],
        });
        // An entry that is not its shape: the list is cut, never taken for whole.
        expect(parseInventory({ ...good, urls: [...good.urls, { url: 3 }] })).toMatchObject({ truncated: true, urls: good.urls });
        expect(parseInventory({ ...good, urls: [...good.urls, { section: "/", url: `https://example.de/${"x".repeat(3000)}` }] })).toMatchObject({ truncated: true, urls: good.urls });
        expect(parseInventory({ ...good, urls: Array.from({ length: 10_001 }, (_value, index) => ({ section: "/", url: `https://example.de/${String(index)}` })) })).toMatchObject({ truncated: true });
        expect(parseInventory({ ...good, urls: Array.from({ length: 10_001 }, (_value, index) => ({ section: "/", url: `https://example.de/${String(index)}` })) })?.urls).toHaveLength(10_000);
    });

    it("drops one address that is too long, or one of too many, and keeps the rest of the answer", () => {
        const long = `https://example.de/${"x".repeat(3000)}`;
        const many = Array.from({ length: 600 }, (_value, index) => `https://example.de/${String(index)}`);
        const parsed = parseInventory({ judged: [long, "https://example.de/a"], read: [long, "https://example.de/a", 7], source: "sitemap", truncated: false, urls: [] });

        // A judged address is cut so it still matches the finding's page, which is cut the same way; a read one is left out.
        expect(parsed?.judged).toStrictEqual([long.slice(0, 2048), "https://example.de/a"]);
        expect(parsed?.read).toStrictEqual(["https://example.de/a"]);
        expect(parsed?.truncated).toBe(false);
        expect(parseInventory({ judged: many, read: many, source: "sitemap", truncated: false, urls: [] })).toMatchObject({ judged: many.slice(0, 500), read: many.slice(0, 500) });
    });

    it("has tried what it read when an older engine does not say what it tried, and is nothing without a usable shape", () => {
        const answer = { judged: [], read: ["https://example.de/a"], source: "links", truncated: false, urls: [] };

        expect(parseInventory(answer)?.attempted).toStrictEqual(["https://example.de/a"]);
        expect(parseInventory({ ...answer, source: "other" })).toBeUndefined();
        expect(parseInventory({ ...answer, judged: "no" })).toBeUndefined();
        expect(parseInventory({ ...answer, truncated: "no" })).toBeUndefined();
        expect(parseInventory(undefined)).toBeUndefined();
    });

    it("reads the pages each browser probe judged, and leaves out an entry that is not a list or a rule with a long name", () => {
        const answer = { judged: [], read: [], source: "sitemap", truncated: false, urls: [] };
        const long = `https://example.de/${"x".repeat(3000)}`;
        const parsed = parseInventory({ ...answer, ruleJudged: { "a11y-focus-trap": ["https://example.de/", 7, long], "a11y-reflow-horizontal-scroll": "no", [`x${"y".repeat(100)}`]: [] } });

        expect(parsed?.ruleJudged).toStrictEqual({ "a11y-focus-trap": ["https://example.de/", long.slice(0, 2048)] });
        // An engine that does not send the lists judges no page for these rules.
        expect(parseInventory(answer)?.ruleJudged).toStrictEqual({});
        expect(parseInventory({ ...answer, ruleJudged: ["https://example.de/"] })?.ruleJudged).toStrictEqual({});
        expect(parseInventory({ ...answer, ruleJudged: Object.fromEntries(Array.from({ length: 60 }, (_value, index) => [`r${String(index)}`, []])) })?.ruleJudged).toSatisfy((lists: Record<string, string[]>) => Object.keys(lists).length === 40);
    });

    it("reads the pages the accessibility scan scanned from the field of their own, cut and filtered like the other lists, and has none when the engine sends none", () => {
        const answer = { judged: [], read: [], source: "sitemap", truncated: false, urls: [] };
        const long = `https://example.de/${"x".repeat(3000)}`;

        expect(parseInventory({ ...answer, a11yScanned: ["https://example.de/", 7, long] })?.a11yScanned).toStrictEqual(["https://example.de/", long.slice(0, 2048)]);
        expect(parseInventory({ ...answer, a11yScanned: [] })?.a11yScanned).toStrictEqual([]);
        expect(parseInventory(answer)).not.toHaveProperty("a11yScanned");
        expect(parseInventory({ ...answer, a11yScanned: "no" })).not.toHaveProperty("a11yScanned");
    });
});

describe("what the engine says about the links", () => {
    it("is read defensively: an entry that is not its shape or too long is left out on its own, and an answer without a shape is nothing", async () => {
        const { parseLinkReport } = await import("../../lunora/lib/engine");
        const long = `https://example.test/${"a".repeat(2100)}`;
        const parsed = parseLinkReport({
            asked: [{ isInternal: true, pages: ["https://example.test/", 5, `https://example.test/${"p".repeat(600)}`], problem: "status", requests: 2, state: "broken", status: 404, url: "https://example.test/a" }, { isInternal: true, state: "weird", url: "https://example.test/b" }, { isInternal: "yes", state: "ok", url: "https://example.test/c" }, { isInternal: true, state: "ok", url: long }, 7],
            dropped: [{ page: "https://example.test/", url: "https://example.test/a" }, { page: 1, url: "x" }],
            found: [{ page: "https://example.test/", targets: ["https://example.test/a", long, 3] }, { page: 5, targets: [] }],
            isFoundCut: false,
        });

        expect(parsed).toStrictEqual({
            asked: [{ isInternal: true, pages: ["https://example.test/"], problem: "status", requests: 2, state: "broken", status: 404, url: "https://example.test/a" }],
            dropped: [{ page: "https://example.test/", url: "https://example.test/a" }],
            found: [{ page: "https://example.test/", targets: ["https://example.test/a"] }],
            isFoundCut: false,
        });
        expect(parseLinkReport({ asked: "no" })).toBeUndefined();
        expect(parseLinkReport(undefined)).toBeUndefined();
    });
});
