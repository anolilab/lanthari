import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import type { Resolver, Transport, TransportRequest, TransportResponse } from "@/lib/site-check/fetch.server";
import { probeAiFiles, probeAiScan, PROBES_BUDGET_MS } from "@/lib/site-check/probe/ai-files.server";
import { SKILLS_SCHEMA } from "@/lib/site-check/probe/ai-files";
import { goodHtml, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";

/** Local fakes only: no request leaves the process and no real site is asked. */

const ORIGIN = "https://example.test";
const resolve: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];

interface Reply {
    body?: string;
    headers?: Record<string, string>;
    status?: number;
}

const JSON_HEADERS = { "content-type": "application/json" };

const serve = (
    answers: Record<string, Reply>,
    { delayMs = 0, fallback = { status: 404 } }: { delayMs?: number; fallback?: Reply } = {},
): { requests: TransportRequest[]; transport: Transport } => {
    const requests: TransportRequest[] = [];
    const transport: Transport = async (request) => {
        requests.push(request);

        if (delayMs > 0) {
            await new Promise((done) => {
                setTimeout(done, delayMs);
            });
        }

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

const SKILL = "---\nname: code-review\n---\nPrüft Code.\n";
const sha = (text: string): string => createHash("sha256").update(text).digest("hex");
const skill = (name: string, text: string, url = `/.well-known/agent-skills/${name}/SKILL.md`) => {
    return { description: "Prüft Code.", digest: `sha256:${sha(text)}`, name, type: "skill-md", url };
};
const INDEX = (skills: unknown[]) => JSON.stringify({ $schema: SKILLS_SCHEMA, skills });

describe("the requests for agents", () => {
    it("asks for nine files of a site that is no shop and for eleven of a shop, the first three of the first version before any other", async () => {
        const plain = serve({});
        const shop = serve({});

        await probeAiFiles(ORIGIN, `${ORIGIN}/`, { fetch: { resolve, transport: plain.transport } });
        await probeAiFiles(ORIGIN, `${ORIGIN}/`, { fetch: { resolve, transport: shop.transport }, isShop: true });

        expect(plain.requests).toHaveLength(9);
        expect(shop.requests).toHaveLength(11);
        expect(
            shop.requests
                .slice(9)
                .map((request) => request.url.pathname)
                .sort(),
        ).toStrictEqual(["/.well-known/acp.json", "/.well-known/ucp"]);
        expect(plain.requests.map((request) => request.url.pathname)).not.toContain("/.well-known/ucp");
        expect(plain.requests.map((request) => request.url.pathname)).not.toContain("/.well-known/acp.json");
        expect(shop.requests.every((request) => request.method === "GET" && request.url.origin === ORIGIN)).toBe(true);
    });

    it("sends an Accept header that names JSON (and linkset+json for the API catalogue) and none that prefers HTML", async () => {
        const server = serve({});

        await probeAiFiles(ORIGIN, `${ORIGIN}/`, { fetch: { resolve, transport: server.transport }, isShop: true });

        const accepts = Object.fromEntries(server.requests.map((request) => [request.url.pathname, request.headers["accept"] ?? ""]));

        expect(accepts["/.well-known/api-catalog"]).toContain("application/linkset+json");
        for (const path of ["/.well-known/oauth-authorization-server", "/.well-known/agent-card.json", "/.well-known/ucp", "/.well-known/acp.json"]) {
            expect(accepts[path], path).toMatch(/^application\/json/);
            expect(accepts[path], path).not.toContain("text/html");
        }
    });

    it("never follows a redirect, takes the file as absent and notes only a redirect to another host", async () => {
        const server = serve({
            "/.well-known/api-catalog": { headers: { location: "https://other.example/api-catalog" }, status: 301 },
            "/.well-known/oauth-protected-resource": { headers: { location: `${ORIGIN}/login` }, status: 302 },
        });
        const probe = await probeAiFiles(ORIGIN, `${ORIGIN}/`, { fetch: { resolve, transport: server.transport } });

        expect(server.requests.every((request) => request.url.hostname === "example.test")).toBe(true);
        expect(server.requests.map((request) => request.url.pathname)).not.toContain("/login");
        expect(
            "entries" in probe &&
                probe.entries
                    .filter((entry) => entry.facts?.redirect === true)
                    .map((entry) => entry.kind)
                    .sort(),
        ).toStrictEqual(["api-catalog"]);
        expect(
            "entries" in probe && probe.entries.every((entry) => entry.outcome !== "not-tested" || entry.kind === "llms-txt" || entry.kind === "tdmrep"),
        ).toBe(true);
    });

    it("takes a redirect to where missing addresses go as no file, and the site's page for one as no file", async () => {
        const soft = "<!doctype html><html><head><title>Nicht gefunden</title></head><body>Gibt es nicht</body></html>";
        const server = serve({}, { fallback: { body: soft, headers: { "content-type": "application/json" }, status: 200 } });
        const probe = await probeAiFiles(ORIGIN, `${ORIGIN}/`, {
            fetch: { resolve, transport: server.transport },
            softNotFound: Buffer.from(soft).subarray(0, 200),
        });

        expect("entries" in probe && probe.entries.filter((entry) => entry.kind !== "markdown").every((entry) => entry.outcome === "absent")).toBe(true);
    });

    it("takes a site that answers 200 with a JSON error object or an empty object for every path as having none of the files", async () => {
        for (const body of ['{"error":"not found"}', "{}", '{"success":false,"message":"Unknown route"}']) {
            const server = serve({}, { fallback: { body, headers: JSON_HEADERS, status: 200 } });
            const probe = await probeAiFiles(ORIGIN, `${ORIGIN}/`, { fetch: { resolve, transport: server.transport }, isShop: true });

            expect(
                "entries" in probe &&
                    probe.entries
                        .filter((entry) => !["llms-txt", "markdown", "tdmrep"].includes(entry.kind))
                        .map((entry) => `${entry.kind} ${entry.outcome}`)
                        .sort(),
            ).toStrictEqual([
                "acp absent",
                "agent-card absent",
                "ai-catalog absent",
                "api-catalog absent",
                "oauth-resource absent",
                "oauth-server absent",
                "skills-index absent",
                "ucp absent",
            ]);
        }
    });

    it("keeps a found file as a verdict and nothing of what it holds", async () => {
        const body = JSON.stringify({ issuer: "https://geheim-9f3a.example", response_types_supported: ["code"], note: "GEHEIM-NOTIZ" });
        const server = serve({ "/.well-known/oauth-authorization-server": { body, headers: JSON_HEADERS } });
        const probe = await probeAiFiles(ORIGIN, `${ORIGIN}/`, { fetch: { resolve, transport: server.transport } });
        const text = JSON.stringify(probe);

        expect(text).not.toContain("geheim");
        expect(text).not.toContain("GEHEIM");
        expect("entries" in probe && probe.entries.find((entry) => entry.kind === "oauth-server")).toStrictEqual({
            facts: { mismatch: "issuer" },
            kind: "oauth-server",
            outcome: "found",
            path: `${ORIGIN}/.well-known/oauth-authorization-server`,
        });
    });

    it("reads a file larger than the 16 KB of the first version, up to 256 KB, and does not judge one past that", async () => {
        const padding = "x".repeat(100_000);
        const big = serve({
            "/.well-known/agent-card.json": {
                body: JSON.stringify({
                    capabilities: {},
                    defaultInputModes: [],
                    defaultOutputModes: [],
                    description: "d",
                    name: "n",
                    pad: padding,
                    skills: [],
                    version: "1",
                }),
                headers: JSON_HEADERS,
            },
        });
        const huge = serve({ "/.well-known/agent-card.json": { body: JSON.stringify({ name: "n", pad: "x".repeat(400_000) }), headers: JSON_HEADERS } });
        const read = async (server: ReturnType<typeof serve>) => probeAiFiles(ORIGIN, `${ORIGIN}/`, { fetch: { resolve, transport: server.transport } });
        const one = await read(big);
        const two = await read(huge);

        expect("entries" in one && one.entries.find((entry) => entry.kind === "agent-card")?.outcome).toBe("found");
        expect("entries" in one && one.entries.find((entry) => entry.kind === "agent-card")?.facts).toBeUndefined();
        expect("entries" in two && two.entries.find((entry) => entry.kind === "agent-card")).toMatchObject({ outcome: "not-tested", reason: "truncated" });
    });

    it("keeps the first of the first version's files at the 16 KB it always read for the reservation file", async () => {
        const server = serve({
            "/.well-known/tdmrep.json": { body: JSON.stringify([{ location: "/", "tdm-reservation": 1, pad: "x".repeat(20_000) }]), headers: JSON_HEADERS },
        });
        const probe = await probeAiFiles(ORIGIN, `${ORIGIN}/`, { fetch: { resolve, transport: server.transport } });

        expect("entries" in probe && probe.entries.find((entry) => entry.kind === "tdmrep")).toMatchObject({ outcome: "not-tested", reason: "truncated" });
    });

    it("does not run with no time left", async () => {
        const server = serve({});

        expect(await probeAiFiles(ORIGIN, `${ORIGIN}/`, { budgetMs: 0, fetch: { resolve, transport: server.transport } })).toStrictEqual({
            reason: "deadline",
        });
        expect(server.requests).toStrictEqual([]);
    });
});

describe("the secrets in the files", () => {
    const KEY = `ghp_${"Q7wXk2MnB4tR9pLcV3dE5fG7hJ9kL1mN3pQ5".slice(0, 36)}`;

    it("names the kind and the address of a file that holds a key, and keeps none of the value or a part of it", async () => {
        const server = serve({
            "/.well-known/agent-card.json": {
                body: JSON.stringify({
                    capabilities: {},
                    defaultInputModes: [],
                    defaultOutputModes: [],
                    description: `Token ${KEY}`,
                    name: "n",
                    skills: [],
                    version: "1",
                }),
                headers: JSON_HEADERS,
            },
        });
        const probe = await probeAiFiles(ORIGIN, `${ORIGIN}/`, { fetch: { resolve, transport: server.transport } });
        const text = JSON.stringify(probe);

        expect("entries" in probe && probe.entries.find((entry) => entry.kind === "agent-card")).toStrictEqual({
            facts: { secret: "github-token" },
            kind: "agent-card",
            outcome: "found",
            path: `${ORIGIN}/.well-known/agent-card.json`,
        });
        for (const part of [KEY, KEY.slice(0, 12), KEY.slice(-12)]) {
            expect(text).not.toContain(part);
        }
    });

    it("looks in the llms.txt and in a file that is wrong too, but not in an answer that is no file", async () => {
        const server = serve({
            "/.well-known/ucp": { body: `{"ucp": {"note": "${KEY}"}}`, headers: JSON_HEADERS },
            "/.well-known/oauth-protected-resource": { body: `{"x": "${KEY}"}`, headers: JSON_HEADERS },
            "/llms.txt": { body: `# Muster\n\nToken ${KEY}\n` },
        });
        const probe = await probeAiFiles(ORIGIN, `${ORIGIN}/`, { fetch: { resolve, transport: server.transport }, isShop: true });
        const withSecret =
            "entries" in probe
                ? probe.entries
                      .filter((entry) => entry.facts?.secret !== undefined)
                      .map((entry) => entry.kind)
                      .sort()
                : [];

        expect(withSecret).toStrictEqual(["llms-txt", "ucp"]);
    });
});

describe("the skill files", () => {
    it("asks for at most three skill files of an index on the same host and compares the hash with the digest, keeping neither", async () => {
        const index = INDEX([
            skill("a", SKILL),
            skill("b", "andere Datei"),
            skill("c", SKILL, "https://cdn.example/c/SKILL.md"),
            skill("d", SKILL),
            skill("e", SKILL),
            skill("f", SKILL),
        ]);
        const server = serve({
            "/.well-known/agent-skills/a/SKILL.md": { body: SKILL, headers: { "content-type": "text/markdown" } },
            "/.well-known/agent-skills/b/SKILL.md": { body: "geändert", headers: { "content-type": "text/markdown" } },
            "/.well-known/agent-skills/d/SKILL.md": { body: SKILL, headers: { "content-type": "text/markdown" } },
            "/.well-known/agent-skills/index.json": { body: index, headers: JSON_HEADERS },
        });
        const probe = await probeAiFiles(ORIGIN, `${ORIGIN}/`, { fetch: { resolve, transport: server.transport } });
        const skillRequests = server.requests.filter((request) => request.url.pathname.endsWith("SKILL.md"));
        const files = "entries" in probe ? probe.entries.filter((entry) => entry.kind === "skill-file") : [];

        expect(skillRequests.map((request) => request.url.pathname)).toStrictEqual([
            "/.well-known/agent-skills/a/SKILL.md",
            "/.well-known/agent-skills/b/SKILL.md",
            "/.well-known/agent-skills/d/SKILL.md",
        ]);
        expect(skillRequests.every((request) => request.url.hostname === "example.test")).toBe(true);
        expect(files.map((entry) => `${entry.path.slice(ORIGIN.length)} ${entry.facts?.digest ?? "match"}`)).toStrictEqual([
            "/.well-known/agent-skills/a/SKILL.md match",
            "/.well-known/agent-skills/b/SKILL.md mismatch",
            "/.well-known/agent-skills/d/SKILL.md match",
        ]);
        expect(JSON.stringify(probe)).not.toContain(sha(SKILL));
        expect(JSON.stringify(probe)).not.toContain("Prüft Code");
        // Nine first requests and three skill files: twelve for a site that is no shop, fourteen at most for a shop.
        expect(server.requests).toHaveLength(12);
    });

    it("asks for no skill file of an index without a digest version, an index that is wrong, or an index that is HTML", async () => {
        for (const body of [JSON.stringify({ skills: [skill("a", SKILL)] }), INDEX([{ name: "a" }]), "<!doctype html><title>x</title>"]) {
            const server = serve({ "/.well-known/agent-skills/index.json": { body, headers: JSON_HEADERS } });

            await probeAiFiles(ORIGIN, `${ORIGIN}/`, { fetch: { resolve, transport: server.transport } });

            expect(server.requests.filter((request) => request.url.pathname.endsWith("SKILL.md"))).toStrictEqual([]);
        }
    });

    it("asks for no skill file at a redirect and keeps a skill that is gone out of the findings", async () => {
        const server = serve({
            "/.well-known/agent-skills/a/SKILL.md": { headers: { location: "https://other.example/a" }, status: 301 },
            "/.well-known/agent-skills/index.json": { body: INDEX([skill("a", SKILL), skill("b", SKILL)]), headers: JSON_HEADERS },
        });
        const probe = await probeAiFiles(ORIGIN, `${ORIGIN}/`, { fetch: { resolve, transport: server.transport } });
        const files = "entries" in probe ? probe.entries.filter((entry) => entry.kind === "skill-file") : [];

        expect(files.map((entry) => entry.outcome)).toStrictEqual(["absent", "absent"]);
        expect(server.requests.every((request) => request.url.hostname === "example.test")).toBe(true);
    });
});

describe("the time window", () => {
    it("fits the requests in the 4 seconds the probe is sure of: fourteen requests, four at a time, with 150 ms each", async () => {
        const index = INDEX([skill("a", SKILL), skill("b", SKILL), skill("c", SKILL)]);
        const server = serve({ "/.well-known/agent-skills/index.json": { body: index, headers: JSON_HEADERS } }, { delayMs: 150 });
        const started = Date.now();
        const probe = await probeAiFiles(ORIGIN, `${ORIGIN}/`, { fetch: { resolve, transport: server.transport }, isShop: true });
        const took = Date.now() - started;

        expect(server.requests).toHaveLength(14);
        expect("entries" in probe && probe.entries.every((entry) => entry.outcome !== "not-tested" || entry.reason !== "deadline")).toBe(true);
        // Three rounds for eleven requests and one for the skill files, four rounds of 150 ms.
        expect(took).toBeLessThan(1500);
    });

    it("takes what the exposed files left of the shared window, never less than its own 4 seconds and never more than the window", async () => {
        const start = scan([pageAt("/", goodHtml())]);
        const server = serve({});
        const options = { fetch: { resolve, transport: server.transport } };
        const left = await probeAiScan(start, { ...options, until: Date.now() + 60_000, windowEndsAt: Date.now() + PROBES_BUDGET_MS });
        const none = await probeAiScan(start, { ...options, until: Date.now() - 1, windowEndsAt: Date.now() + PROBES_BUDGET_MS });

        expect("entries" in left).toBe(true);
        expect(none).toStrictEqual({ reason: "deadline" });
        expect(PROBES_BUDGET_MS).toBe(14_000);
    });

    it("asks for the shop files when the owner said the site sells online, whatever its pages look like", async () => {
        const server = serve({});

        await probeAiScan(scan([pageAt("/", goodHtml())]), { fetch: { resolve, transport: server.transport }, isShop: true });

        expect(server.requests).toHaveLength(11);
    });

    it("asks for the shop files only for a site the check recognised as a shop", async () => {
        const cart = '<a href="/warenkorb">Warenkorb</a><button>In den Warenkorb</button><span>19,90 €</span>';
        const shopScan = scan([pageAt("/", goodHtml("", `<h1>Shop</h1>${cart}`))]);
        const plainScan = scan([pageAt("/", goodHtml())]);
        const shopServer = serve({});
        const plainServer = serve({});

        await probeAiScan(shopScan, { fetch: { resolve, transport: shopServer.transport } });
        await probeAiScan(plainScan, { fetch: { resolve, transport: plainServer.transport } });

        expect(plainServer.requests).toHaveLength(9);
        expect(shopServer.requests).toHaveLength(11);
        expect(shopServer.requests.map((request) => request.url.pathname)).toEqual(expect.arrayContaining(["/.well-known/ucp", "/.well-known/acp.json"]));
    });
});
