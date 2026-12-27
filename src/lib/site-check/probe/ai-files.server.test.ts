import { describe, expect, it } from "vitest";

import type { Resolver, Transport, TransportRequest, TransportResponse } from "@/lib/site-check/fetch.server";
import { AI_PROBE_BUDGET_MS, probeAiFiles, probeAiScan } from "@/lib/site-check/probe/ai-files.server";
import { goodHtml, page, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";

/** Local fakes only: no request leaves the process and no real site is asked. */

const ORIGIN = "https://example.test";
const resolve: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];

interface Reply {
    body?: string;
    headers?: Record<string, string>;
    status?: number;
}

const serve = (answers: Record<string, Reply>, fallback: Reply = { status: 404 }): { requests: TransportRequest[]; transport: Transport } => {
    const requests: TransportRequest[] = [];
    const transport: Transport = async (request) => {
        requests.push(request);

        const reply = answers[request.url.pathname] ?? fallback;
        const response: TransportResponse = {
            body: (async function* body() {
                yield Buffer.from(reply.body ?? "");
            })(),
            headers: { "content-type": "text/plain", ...reply.headers },
            status: reply.status ?? 200,
        };

        return response;
    };

    return { requests, transport };
};

describe("the probe of the files for AI assistants", () => {
    it("makes nine requests for a site that is no shop, the start page with the Accept header for Markdown and the llms.txt and the reservation file with the page's own", async () => {
        const server = serve({
            "/": { body: "# Start", headers: { "content-type": "text/markdown" } },
            "/llms.txt": { body: "# Beispiel\n" },
            "/.well-known/tdmrep.json": { body: '[{"location":"/","tdm-reservation":1}]', headers: { "content-type": "application/json" } },
        });
        const probe = await probeAiFiles(ORIGIN, `${ORIGIN}/`, { fetch: { resolve, transport: server.transport } });

        expect(server.requests.map((request) => request.url.pathname).sort()).toStrictEqual([
            "/",
            "/.well-known/agent-card.json",
            "/.well-known/agent-skills/index.json",
            "/.well-known/ai-catalog.json",
            "/.well-known/api-catalog",
            "/.well-known/oauth-authorization-server",
            "/.well-known/oauth-protected-resource",
            "/.well-known/tdmrep.json",
            "/llms.txt",
        ]);
        // The requests of the first version come first: a short window never takes them from a check that had them.
        expect(
            server.requests
                .slice(0, 3)
                .map((request) => request.url.pathname)
                .sort(),
        ).toStrictEqual(["/", "/.well-known/tdmrep.json", "/llms.txt"]);
        expect(server.requests.every((request) => request.method === "GET")).toBe(true);

        const accepts = Object.fromEntries(server.requests.map((request) => [request.url.pathname, request.headers["accept"]]));

        expect(accepts["/"]).toBe("text/markdown");
        expect(accepts["/llms.txt"]).toContain("text/html");
        expect(accepts["/.well-known/tdmrep.json"]).toContain("text/html");
        // No range and no other encoding on any of them: only the Accept header differs.
        expect(server.requests.every((request) => request.headers["range"] === undefined)).toBe(true);
        expect(probe).toMatchObject({
            entries: expect.arrayContaining([
                { kind: "llms-txt", outcome: "found", path: `${ORIGIN}/llms.txt` },
                { kind: "markdown", outcome: "found", path: `${ORIGIN}/` },
            ]),
            origin: ORIGIN,
        });
    });

    it("keeps nothing of an answer but its verdict", async () => {
        const server = serve({ "/llms.txt": { body: "# GEHEIM-9f3a\n" } });
        const probe = await probeAiFiles(ORIGIN, `${ORIGIN}/`, { fetch: { resolve, transport: server.transport } });

        expect(JSON.stringify(probe)).not.toContain("GEHEIM-9f3a");
    });

    it("follows no redirect", async () => {
        const server = serve({ "/llms.txt": { headers: { location: "https://other.example/llms.txt" }, status: 301 } });
        const probe = await probeAiFiles(ORIGIN, `${ORIGIN}/`, { fetch: { resolve, transport: server.transport } });

        expect(server.requests.every((request) => request.url.hostname === "example.test")).toBe(true);
        expect(probe).toMatchObject({
            entries: expect.arrayContaining([{ kind: "llms-txt", outcome: "not-tested", path: `${ORIGIN}/llms.txt`, reason: "redirect-not-followed" }]),
        });
    });

    it("counts an answer that is the site's page for an address that does not exist as no file", async () => {
        const soft = "<!doctype html><html><head><title>Nicht gefunden</title></head><body>Gibt es nicht</body></html>";
        const server = serve({}, { body: soft, status: 200 });
        const probe = await probeAiFiles(ORIGIN, `${ORIGIN}/`, {
            fetch: { resolve, transport: server.transport },
            softNotFound: Buffer.from(soft).subarray(0, 200),
        });

        expect(probe).toMatchObject({
            entries: expect.arrayContaining([
                { kind: "llms-txt", outcome: "absent", path: `${ORIGIN}/llms.txt` },
                { kind: "tdmrep", outcome: "absent", path: `${ORIGIN}/.well-known/tdmrep.json` },
            ]),
        });
    });

    it("does not run with no time left", async () => {
        const server = serve({});

        expect(await probeAiFiles(ORIGIN, `${ORIGIN}/`, { budgetMs: 0, fetch: { resolve, transport: server.transport } })).toStrictEqual({
            reason: "deadline",
        });
        expect(server.requests).toStrictEqual([]);
        expect(AI_PROBE_BUDGET_MS).toBeLessThanOrEqual(4000);
    });
});

describe("the probe of a scan", () => {
    it("asks nothing when the start page was not read, and nothing of another host", async () => {
        const server = serve({});
        const options = { fetch: { resolve, transport: server.transport } };

        expect(await probeAiScan(scan([]), options)).toStrictEqual({ reason: "start-page" });
        expect(await probeAiScan(scan([page(goodHtml(), { finalUrl: "https://sibling.example/", status: 200 })]), options)).toStrictEqual({
            reason: "other-host",
        });
        expect(server.requests).toStrictEqual([]);
    });

    it("asks the origin the start page landed on, with the page the site gives for a missing address as the baseline", async () => {
        const server = serve({ "/": { body: "<html></html>", headers: { "content-type": "text/html" } } });
        const missing = pageAt("/gibt-es-nicht", "<html><title>Nicht gefunden</title></html>", { role: "not-found" });
        const probe = await probeAiScan(scan([pageAt("/", goodHtml()), missing]), { fetch: { resolve, transport: server.transport } });

        expect(probe).toMatchObject({ origin: ORIGIN });
        expect(server.requests).toHaveLength(9);
    });

    it("takes a redirect of a file as no file only when it leads where the site sends a missing address", async () => {
        const moved: Reply = { headers: { location: `${ORIGIN}/` }, status: 302 };
        const outcomes = async (chain: { status: number; url: string }[], status = 200, finalUrl = `${ORIGIN}/`): Promise<unknown> => {
            const server = serve({ "/": { body: "<html></html>", headers: { "content-type": "text/html" } } }, moved);
            const missing = pageAt("/gibt-es-nicht", goodHtml(), { chain, finalUrl, role: "not-found", status });
            const probe = await probeAiScan(scan([pageAt("/", goodHtml()), missing]), { fetch: { resolve, transport: server.transport } });

            return "entries" in probe
                ? probe.entries.filter((entry) => entry.kind === "llms-txt" || entry.kind === "tdmrep").map((entry) => entry.outcome)
                : probe;
        };

        expect(await outcomes([{ status: 302, url: `${ORIGIN}/gibt-es-nicht` }])).toStrictEqual(["absent", "absent"]);
        expect(await outcomes([])).toStrictEqual(["not-tested", "not-tested"]);
        // A redirect that only tidies the address and ends in a 404, or one to another page, says nothing of the file.
        expect(await outcomes([{ status: 301, url: `${ORIGIN}/gibt-es-nicht` }], 404, `${ORIGIN}/gibt-es-nicht/`)).toStrictEqual(["not-tested", "not-tested"]);
        expect(await outcomes([{ status: 302, url: `${ORIGIN}/gibt-es-nicht` }], 200, `${ORIGIN}/fehler`)).toStrictEqual(["not-tested", "not-tested"]);
    });
});
