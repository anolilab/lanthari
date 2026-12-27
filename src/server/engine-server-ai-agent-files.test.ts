import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Resolver, Transport, TransportRequest, TransportResponse } from "@/lib/site-check/fetch.server";
import { withHostLedger } from "@/lib/site-check/host-ledger";
import { createTimeline, withTimeline } from "@/lib/site-check/timeline";
import type { CheckInput } from "@/server/engine-server";
import { afterBrowserSteps, parseInput } from "@/server/engine-server";

/**
 * The files for AI agents in a whole check, over a fake transport (no request leaves the process, no real site is asked): the findings they produce, the one row that says none found, the files of the shop
 * protocols asked for a shop only, and that no value of any file, and no part of a key, is anywhere in the report.
 */

const ORIGIN = "https://example.test";
const resolve: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];
const PLAIN = `<!doctype html><html lang="de"><head><title>Muster</title></head><body><h1>Start</h1><a href="/impressum">Impressum</a></body></html>`;
const SHOP = `<!doctype html><html lang="de"><head><title>Shop</title></head><body><h1>Shop</h1><a href="/warenkorb">Warenkorb</a><button>In den Warenkorb</button><a href="/impressum">Impressum</a></body></html>`;
const KEY = `ghp_${"Q7wXk2MnB4tR9pLcV3dE5fG7hJ9kL1mN3pQ5".slice(0, 36)}`;
const JSON_HEADERS = { "content-type": "application/json" };

interface Reply {
    body?: string;
    headers?: Record<string, string>;
    status?: number;
}

const serve = (start: string, answers: Record<string, Reply>): { requests: TransportRequest[]; transport: Transport } => {
    const requests: TransportRequest[] = [];
    const transport: Transport = async (request) => {
        requests.push(request);

        const { pathname } = request.url;
        const isStart = pathname === "/" && request.headers["accept"] !== "text/markdown";
        const reply: Reply = isStart ? { body: start, headers: { "content-type": "text/html; charset=utf-8" } } : (answers[pathname] ?? { status: 404 });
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

const inputOf = (body: Record<string, unknown>): CheckInput => {
    const input = parseInput({ locale: "de", url: ORIGIN, ...body });

    if (input === undefined) {
        throw new Error("the test body is not an input");
    }

    return input;
};

type Row = { observation?: string; reasonCode?: string; ruleId: string; severity?: string; state?: string };

const check = async (start: string, answers: Record<string, Reply>, body: Record<string, unknown> = { exposedFiles: true }) => {
    const server = serve(start, answers);
    const result = await withHostLedger(async () =>
        withTimeline(createTimeline(), async () =>
            afterBrowserSteps(ORIGIN, inputOf(body), Date.now(), { skipped: {}, tickets: {} }, { resolve, transport: server.transport }),
        ),
    );
    const report = result.report as { findings: Row[]; fine: Row[]; notTested: Row[] };

    return { report, requests: server.requests, text: JSON.stringify(result.report) };
};

const card = (extra: Record<string, unknown> = {}) =>
    JSON.stringify({
        capabilities: {},
        defaultInputModes: [],
        defaultOutputModes: [],
        description: "Ein Agent",
        name: "Agent",
        skills: [],
        version: "1.0.0",
        ...extra,
    });

describe("the files for agents in a check of a verified domain", () => {
    beforeEach(() => {
        vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("says none found and nothing to do for an ordinary site, with one row and no finding, and asks for no shop file", async () => {
        const { report, requests } = await check(PLAIN, {});
        const rows = [...report.findings, ...report.fine, ...report.notTested].filter((row) =>
            ["ai-agent-interfaces", "ai-agent-file-invalid", "ai-agent-file-secret", "ai-agent-files-disagree", "ai-skill-digest-mismatch"].includes(
                row.ruleId,
            ),
        );

        expect(rows.map((row) => `${row.ruleId} ${row.state ?? "found"}`)).toStrictEqual(["ai-agent-interfaces ok", "ai-agent-interfaces not-applicable"]);
        expect(rows.find((row) => row.state === "ok")?.observation).toContain("nichts zu tun");
        expect(requests.map((request) => request.url.pathname)).not.toContain("/.well-known/ucp");
        expect(requests.map((request) => request.url.pathname)).not.toContain("/.well-known/acp.json");
    });

    it("asks for the two shop files of a site it recognised as a shop, and shows no no-shop row", async () => {
        const { report, requests } = await check(SHOP, {});

        expect(requests.map((request) => request.url.pathname)).toEqual(expect.arrayContaining(["/.well-known/ucp", "/.well-known/acp.json"]));
        expect(report.notTested.some((row) => row.ruleId === "ai-agent-interfaces")).toBe(false);
    });

    it("finds a file that is wrong, names it, and shows a valid one as found", async () => {
        const { report } = await check(PLAIN, {
            "/.well-known/agent-card.json": { body: JSON.stringify({ capabilities: {}, name: "Agent", skills: [] }), headers: JSON_HEADERS },
            "/.well-known/oauth-protected-resource": { body: JSON.stringify({ authorization_servers: [], resource: ORIGIN }), headers: JSON_HEADERS },
        });
        const invalid = report.findings.filter((row) => row.ruleId === "ai-agent-file-invalid");

        expect(invalid).toHaveLength(1);
        expect(invalid[0]?.severity).toBe("low");
        expect(invalid[0]?.observation).toContain("https://example.test/.well-known/agent-card.json");
        expect(invalid[0]?.observation).toContain("„description“");
        expect(report.fine.find((row) => row.ruleId === "ai-agent-interfaces")?.observation).toContain("/.well-known/oauth-protected-resource");
    });

    it("finds a key in a file as a medium finding naming the file and the kind, and puts no part of the key in the report", async () => {
        const { report, text } = await check(PLAIN, {
            "/.well-known/agent-card.json": { body: card({ description: `Schlüssel ${KEY}` }), headers: JSON_HEADERS },
        });
        const secret = report.findings.filter((row) => row.ruleId === "ai-agent-file-secret");

        expect(secret).toHaveLength(1);
        expect(secret[0]?.severity).toBe("medium");
        expect(secret[0]?.observation).toContain("GitHub token");
        expect(secret[0]?.observation).toContain("https://example.test/.well-known/agent-card.json");

        for (const part of [KEY, KEY.slice(0, 10), KEY.slice(-10), KEY.slice(4, 20)]) {
            expect(text).not.toContain(part);
        }
    });

    it("does not report a documentation placeholder as a key", async () => {
        const { report } = await check(PLAIN, {
            "/.well-known/agent-card.json": {
                body: card({
                    description: "Beispiel: ghp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx und AKIAIOSFODNN7EXAMPLE und sk_live_YOUR_STRIPE_SECRET_KEY_HERE",
                }),
                headers: JSON_HEADERS,
            },
        });

        expect(report.findings.some((row) => row.ruleId === "ai-agent-file-secret")).toBe(false);
    });

    it("finds an issuer that is not the address, once for the file, and quotes no value of the file", async () => {
        const { report, text } = await check(PLAIN, {
            "/.well-known/oauth-authorization-server": {
                body: JSON.stringify({ issuer: "https://geheim-9f3a.example", response_types_supported: ["code"] }),
                headers: JSON_HEADERS,
            },
        });

        expect(report.findings.filter((row) => row.ruleId === "ai-agent-files-disagree")).toHaveLength(1);
        expect(text).not.toContain("geheim-9f3a");
    });

    it("reads a skill file of the index and reports the one whose hash differs, with the request counted", async () => {
        const index = JSON.stringify({
            $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
            skills: [{ description: "x", digest: `sha256:${"0".repeat(64)}`, name: "a", type: "skill-md", url: "/.well-known/agent-skills/a/SKILL.md" }],
        });
        const { report, requests } = await check(PLAIN, {
            "/.well-known/agent-skills/a/SKILL.md": { body: "---\nname: a\n---\nText", headers: { "content-type": "text/markdown" } },
            "/.well-known/agent-skills/index.json": { body: index, headers: JSON_HEADERS },
        });

        expect(report.findings.filter((row) => row.ruleId === "ai-skill-digest-mismatch")).toHaveLength(1);
        expect(requests.filter((request) => request.url.pathname.endsWith("SKILL.md"))).toHaveLength(1);
    });

    it("takes a site that answers every path with a 200 JSON error object as having none of the files", async () => {
        const server = serve(PLAIN, {});
        const wrapped: Transport = async (request) => {
            const isPage = request.url.pathname === "/" && request.headers["accept"] !== "text/markdown";

            if (isPage || request.url.pathname === "/llms.txt") {
                return server.transport(request);
            }

            return {
                body: (async function* body() {
                    yield Buffer.from('{"error":"not found","status":404}');
                })(),
                headers: JSON_HEADERS,
                status: 200,
            };
        };
        const result = await withHostLedger(async () =>
            withTimeline(createTimeline(), async () =>
                afterBrowserSteps(ORIGIN, inputOf({ exposedFiles: true }), Date.now(), { skipped: {}, tickets: {} }, { resolve, transport: wrapped }),
            ),
        );
        const report = result.report as { findings: Row[]; fine: Row[] };

        expect(report.findings.filter((row) => row.ruleId.startsWith("ai-agent-") || row.ruleId === "ai-skill-digest-mismatch")).toStrictEqual([]);
        expect(report.fine.find((row) => row.ruleId === "ai-agent-interfaces")?.observation).toContain("nichts zu tun");
    });

    it("sends none of these requests and shows no row for a free check", async () => {
        const { report, requests } = await check(PLAIN, {}, { exposedFiles: true, respectRobots: true });
        const rows = [...report.findings, ...report.fine, ...report.notTested].filter(
            (row) => row.ruleId.startsWith("ai-agent-") || row.ruleId === "ai-skill-digest-mismatch",
        );

        expect(rows).toStrictEqual([]);
        expect(
            requests.filter((request) => request.url.pathname.startsWith("/.well-known/") && !["/.well-known/security.txt"].includes(request.url.pathname)),
        ).toStrictEqual([]);
    });
});
