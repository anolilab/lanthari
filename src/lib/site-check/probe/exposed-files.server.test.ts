import { describe, expect, it } from "vitest";

import type { Resolver, Transport, TransportRequest, TransportResponse } from "@/lib/site-check/fetch.server";
import type { HttpScan } from "@/lib/site-check/http-types";
import { probeExposedFiles, probeScan } from "@/lib/site-check/probe/exposed-files.server";

/** Local fakes only: no request leaves the process and no real site is asked. */

const ORIGIN = "https://example.test";
const resolve: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];

interface Reply {
    body?: string | Buffer;
    chunks?: number;
    headers?: Record<string, string>;
    status?: number;
}

interface Fake {
    consumed: { value: number };
    requests: TransportRequest[];
    transport: Transport;
}

/** A transport that answers by path. `chunks` sends the body in many 1 KB pieces, so a read that does not stop is seen in `consumed`. */
const fake = (answers: Record<string, Reply>, fallback: Reply = { status: 404 }): Fake => {
    const requests: TransportRequest[] = [];
    const consumed = { value: 0 };
    const transport: Transport = async (request) => {
        requests.push(request);

        const reply = answers[request.url.pathname] ?? fallback;
        const body = typeof reply.body === "string" ? Buffer.from(reply.body) : (reply.body ?? Buffer.alloc(0));
        const response: TransportResponse = {
            body: (async function* generate() {
                if (reply.chunks === undefined) {
                    consumed.value += body.length;
                    yield body;

                    return;
                }

                for (let index = 0; index < reply.chunks; index += 1) {
                    consumed.value += 1024;
                    yield Buffer.alloc(1024, 65);
                }
            })(),
            headers: { "content-type": "text/plain", ...reply.headers },
            status: reply.status ?? 200,
        };

        return response;
    };

    return { consumed, requests, transport };
};

const run = async (answers: Record<string, Reply>, options: { budgetMs?: number; fallback?: Reply; softNotFound?: Buffer } = {}) => {
    const server = fake(answers, options.fallback);
    const probe = await probeExposedFiles(ORIGIN, {
        ...(options.budgetMs !== undefined && { budgetMs: options.budgetMs }),
        fetch: { resolve, transport: server.transport },
        ...(options.softNotFound !== undefined && { softNotFound: options.softNotFound }),
    });

    return { probe, server };
};

const entriesOf = (probe: Awaited<ReturnType<typeof run>>["probe"]) => {
    if (!("entries" in probe)) {
        throw new Error(`the probe did not run: ${probe.reason}`);
    }

    return probe.entries;
};

describe("probeExposedFiles", () => {
    it("asks only for the fixed paths, at most 12 requests, each a GET for the first 200 bytes without compression", async () => {
        const { probe, server } = await run({});
        const paths = server.requests.map((request) => request.url.pathname);

        expect(server.requests.length).toBeLessThanOrEqual(12);
        expect(new Set(paths).size).toBe(paths.length);
        expect(new Set(paths)).toStrictEqual(
            new Set([
                "/.git/HEAD",
                "/.svn/entries",
                "/.env",
                "/wp-config.php.bak",
                "/backup.zip",
                "/dump.sql",
                "/.DS_Store",
                "/uploads/",
                "/backup/",
                "/backups/",
                "/.well-known/security.txt",
                "/security.txt",
            ]),
        );

        for (const request of server.requests) {
            expect(request.method).toBe("GET");
            expect(request.url.origin).toBe(ORIGIN);
            expect(request.url.search).toBe("");
            expect(request.headers["range"]).toBe("bytes=0-199");
            expect(request.headers["accept-encoding"]).toBe("identity");
        }

        expect(entriesOf(probe).every((entry) => entry.outcome === "absent")).toBe(true);
    });

    it("asks for /security.txt only when /.well-known/security.txt has no file", async () => {
        const present = await run({ "/.well-known/security.txt": { body: "Contact: mailto:s@example.test\nExpires: 2999-01-01T00:00:00Z\n" } });

        expect(present.server.requests.map((request) => request.url.pathname)).not.toContain("/security.txt");
        expect(entriesOf(present.probe).find((entry) => entry.kind === "security-txt")).toMatchObject({
            facts: { contact: "present", expires: "valid" },
            outcome: "found",
            path: "/.well-known/security.txt",
        });

        const legacy = await run({ "/security.txt": { body: "Contact: mailto:s@example.test\n" } });

        expect(legacy.server.requests.map((request) => request.url.pathname)).toContain("/security.txt");
        expect(
            entriesOf(legacy.probe)
                .filter((entry) => entry.kind === "security-txt")
                .map((entry) => [entry.path, entry.outcome]),
        ).toStrictEqual([
            ["/.well-known/security.txt", "absent"],
            ["/security.txt", "found"],
        ]);

        const redirected = await run({ "/.well-known/security.txt": { headers: { location: "/security.txt" }, status: 301 } });

        expect(redirected.server.requests.map((request) => request.url.pathname)).not.toContain("/security.txt");
        expect(entriesOf(redirected.probe).filter((entry) => entry.kind === "security-txt")).toMatchObject([
            { outcome: "not-tested", reason: "redirect-not-followed" },
        ]);
    });

    it("follows no redirect: not to another host, not to the same one", async () => {
        const { probe, server } = await run({
            "/.env": { headers: { location: "https://other.test/.env" }, status: 302 },
            "/.git/HEAD": { headers: { location: "/.git/HEAD/" }, status: 301 },
            "/backup.zip": { headers: { location: "/elsewhere.zip" }, status: 307 },
        });

        expect(server.requests.some((request) => request.url.host !== "example.test")).toBe(false);
        expect(server.requests.map((request) => request.url.pathname)).not.toContain("/elsewhere.zip");
        expect(server.requests.map((request) => request.url.pathname).filter((path) => path === "/.git/HEAD" || path === "/.git/HEAD/")).toStrictEqual([
            "/.git/HEAD",
        ]);
        expect(entriesOf(probe).find((entry) => entry.path === "/.env")?.outcome).toBe("absent");
    });

    it("counts a file as exposed only when it matches, and a soft 404 that answers 200 with a page as absent", async () => {
        const soft: Reply = {
            body: "<!doctype html><html><head><title>Fehler</title></head><body>Seite nicht gefunden</body></html>",
            headers: { "content-type": "text/html" },
        };
        const { probe } = await run({ "/.env": { body: "APP_ENV=production\n" }, "/.git/HEAD": { body: "ref: refs/heads/main\n" } }, { fallback: soft });
        const outcomes = Object.fromEntries(entriesOf(probe).map((entry) => [entry.path, entry.outcome]));

        expect(outcomes["/.env"]).toBe("found");
        expect(outcomes["/.git/HEAD"]).toBe("found");
        expect(
            Object.entries(outcomes)
                .filter(([, outcome]) => outcome === "found")
                .map(([path]) => path)
                .sort(),
        ).toStrictEqual(["/.env", "/.git/HEAD"]);
    });

    it("stops reading a body after about 200 bytes, however much the server sends", async () => {
        // The fake sends 1 KB pieces without end for every path but one: a read that did not stop would consume them all (the real socket is closed once the cap is reached).
        const { probe, server } = await run({}, { fallback: { chunks: 100_000 } });

        expect(server.requests).toHaveLength(12);
        // One piece at most for each request: the cap of 200 bytes is reached with the first.
        expect(server.consumed.value).toBeLessThanOrEqual(12 * 2 * 1024);
        expect(entriesOf(probe).every((entry) => entry.outcome === "absent")).toBe(true);
    });

    it("judges a large file by its first bytes only", async () => {
        const { probe } = await run({
            "/backup.zip": { body: Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(100_000)]) },
            "/dump.sql": { body: `-- MySQL dump 10.13\n${"INSERT INTO t VALUES (1);\n".repeat(5000)}` },
        });

        expect(entriesOf(probe).find((entry) => entry.path === "/backup.zip")?.outcome).toBe("found");
        expect(entriesOf(probe).find((entry) => entry.path === "/dump.sql")?.outcome).toBe("found");
    });

    it("counts a 403 for a file that must not be reachable as not reachable, and for the security.txt as not tested", async () => {
        const forbidden = await run({}, { fallback: { body: "Forbidden", status: 403 } });
        const entries403 = entriesOf(forbidden.probe);

        expect(entries403.filter((entry) => entry.kind !== "security-txt").every((entry) => entry.outcome === "absent")).toBe(true);
        expect(entries403.filter((entry) => entry.kind === "security-txt")).toMatchObject([
            { outcome: "not-tested", reason: "access-refused", path: "/.well-known/security.txt" },
        ]);
    });

    it("does not test a site that rate-limits every request, and never says it is clean", async () => {
        const limited = await run({}, { fallback: { status: 429 } });
        const entries = entriesOf(limited.probe);

        expect(entries.every((entry) => entry.outcome === "not-tested" && entry.reason === "rate-limited")).toBe(true);
        // The ledger of the check holds the site back after the first 429: not every path is asked.
        expect(limited.server.requests.length).toBeLessThan(10);
    });

    it("is a probe that did not run when there is no time left", async () => {
        const { probe, server } = await run({}, { budgetMs: 0 });

        expect(probe).toStrictEqual({ reason: "deadline" });
        expect(server.requests).toHaveLength(0);
    });

    it("goes through the guard: a host that resolves to a private address is never asked", async () => {
        const server = fake({});
        const probe = await probeExposedFiles(ORIGIN, { fetch: { resolve: async () => [{ address: "10.0.0.5", family: 4 }], transport: server.transport } });

        expect(server.requests).toHaveLength(0);
        expect(entriesOf(probe).every((entry) => entry.outcome === "not-tested" && entry.reason === "blocked")).toBe(true);
    });

    it("keeps no byte of a file: the result holds paths, kinds and verdicts only", async () => {
        const secret = "TOP-SECRET-VALUE-9f8e7d";
        const { probe } = await run({
            "/.env": { body: `API_KEY=${secret}\n` },
            "/.git/HEAD": { body: `ref: refs/heads/${secret}\n` },
            "/dump.sql": { body: `-- MySQL dump\n-- ${secret}\n` },
        });

        expect(JSON.stringify(probe)).not.toContain(secret);
        expect(
            entriesOf(probe)
                .filter((entry) => entry.outcome === "found")
                .map((entry) => entry.path),
        ).toStrictEqual(["/.git/HEAD", "/.env", "/dump.sql"]);
    });
});

describe("probeScan", () => {
    const scanOf = (pages: HttpScan["pages"]): HttpScan => ({ origin: ORIGIN, pages });
    const start = (finalUrl = `${ORIGIN}/`, status = 200): HttpScan["pages"][number] => ({
        body: "<html></html>",
        finalUrl,
        headers: { "content-type": "text/html" },
        role: "start",
        status,
        url: `${ORIGIN}/`,
    });

    it("does not run without a start page that answered 200", async () => {
        expect(await probeScan(scanOf([]), {})).toStrictEqual({ reason: "start-page" });
        expect(await probeScan(scanOf([start(`${ORIGIN}/`, 503)]), {})).toStrictEqual({ reason: "start-page" });
    });

    it("asks the origin the start page landed on, not the one that was asked for", async () => {
        const server = fake({});
        const probe = await probeScan(scanOf([start("https://www.example.test/")]), { fetch: { resolve, transport: server.transport } });

        expect(server.requests.length).toBeGreaterThan(0);
        expect(new Set(server.requests.map((request) => request.url.origin))).toStrictEqual(new Set(["https://www.example.test"]));
        expect(probe).toMatchObject({ origin: "https://www.example.test" });
    });

    it.each([
        ["https://example.test/", "https://example.test", "the same host"],
        ["https://www.example.test/", "https://example.test", "the www twin of an apex host"],
        ["https://example.test/", "https://www.example.test", "the apex of a www host"],
    ])("probes %s for a check of %s: %s", async (landed, asked) => {
        const server = fake({});
        const probe = await probeScan(
            {
                origin: asked,
                pages: [{ body: "<html></html>", finalUrl: landed, headers: { "content-type": "text/html" }, role: "start", status: 200, url: `${asked}/` }],
            },
            { fetch: { resolve, transport: server.transport } },
        );

        expect(server.requests.length).toBeGreaterThan(0);
        expect(probe).toMatchObject({ origin: new URL(landed).origin });
    });

    it.each([
        ["https://bob.netlify.app/", "https://alice.netlify.app"],
        ["https://www.uni-x.de/", "https://blog.uni-x.de"],
        ["https://other.test/", "https://example.test"],
    ])("sends no request at all when the start page led to %s from the verified %s: only that exact host is verified", async (landed, asked) => {
        const server = fake({ "/.env": { body: "APP_ENV=production\n" } });
        const probe = await probeScan(
            {
                origin: asked,
                pages: [{ body: "<html></html>", finalUrl: landed, headers: { "content-type": "text/html" }, role: "start", status: 200, url: `${asked}/` }],
            },
            { fetch: { resolve, transport: server.transport } },
        );

        expect(probe).toStrictEqual({ reason: "other-host" });
        expect(server.requests).toHaveLength(0);
    });

    it("takes the page the site gave for an address that does not exist as the soft-404 baseline", async () => {
        const body = "APP_ENV=production\n";
        const server = fake({ "/.env": { body } });
        const probe = await probeScan(
            scanOf([
                start(),
                {
                    body,
                    finalUrl: `${ORIGIN}/pruefung-seite-nicht-vorhanden`,
                    headers: {},
                    role: "not-found",
                    status: 200,
                    url: `${ORIGIN}/pruefung-seite-nicht-vorhanden`,
                },
            ]),
            { fetch: { resolve, transport: server.transport } },
        );

        expect(entriesOf(probe).find((entry) => entry.path === "/.env")?.outcome).toBe("absent");
    });
});
