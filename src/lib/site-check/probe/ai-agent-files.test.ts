import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import type { AiFileKind } from "@/lib/site-check/http-types";
import { classifyAiFile, SKILLS_SCHEMA } from "@/lib/site-check/probe/ai-files";
import { secretKindOf } from "@/lib/site-check/probe/secrets";

/** Local fakes only: no request is made. */

const ORIGIN = "https://example.test";
const JSON_HEADERS = { "content-type": "application/json" };
const SOFT = Buffer.from("<!doctype html><html><head><title>Nicht gefunden</title></head>");

const answer = (body: string, status = 200, headers: Record<string, string> = JSON_HEADERS, truncated = false) => {
    return { bytes: Buffer.from(body), headers, status, truncated };
};

const judge = (kind: AiFileKind, reply: ReturnType<typeof answer>, softNotFound?: Buffer) =>
    classifyAiFile(kind, reply, softNotFound, { origin: ORIGIN, url: `${ORIGIN}/.well-known/${kind}` });

const APIS = JSON.stringify({ linkset: [{ anchor: `${ORIGIN}/api`, "service-desc": [{ href: `${ORIGIN}/api/spec` }] }] });
const OAUTH = JSON.stringify({ issuer: ORIGIN, response_types_supported: ["code"], token_endpoint: `${ORIGIN}/token` });
const RESOURCE = JSON.stringify({ authorization_servers: [ORIGIN], resource: ORIGIN });
const CATALOG = JSON.stringify({
    entries: [{ identifier: "urn:air:example.test:mcp:x", type: "application/mcp-server-card+json", url: `${ORIGIN}/mcp/server-card` }],
    specVersion: "0.9",
});
const CARD = JSON.stringify({
    capabilities: {},
    defaultInputModes: ["text/plain"],
    defaultOutputModes: ["text/plain"],
    description: "Ein Agent",
    name: "Agent",
    skills: [],
    version: "1.0.0",
});
const UCP = JSON.stringify({ ucp: { services: {}, version: "2026-01-11" } });
const ACP = JSON.stringify({
    api_base_url: `${ORIGIN}/acp`,
    capabilities: { services: ["checkout"] },
    protocol: { name: "acp", supported_versions: ["2026-04-17"], version: "2026-04-17" },
    transports: ["rest"],
});

const VALID: ReadonlyArray<readonly [AiFileKind, string]> = [
    ["api-catalog", APIS],
    ["oauth-server", OAUTH],
    ["oauth-resource", RESOURCE],
    ["ai-catalog", CATALOG],
    ["agent-card", CARD],
    ["ucp", UCP],
    ["acp", ACP],
];

describe("a JSON file of a standard for agents", () => {
    it.each(VALID)("is found and valid for a complete %s", (kind, body) => {
        expect(judge(kind, answer(body))).toStrictEqual({ outcome: "found" });
        // Also with a byte order mark and a media type of the structured syntax.
        expect(
            judge(kind, answer(`\uFEFF${body}`, 200, { "content-type": 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"' })),
        ).toStrictEqual({ outcome: "found" });
    });

    it("is wrong when it is JSON at status 200 and does not parse, and names no byte of the body", () => {
        const verdict = judge("agent-card", answer('{"name": "GEHEIM-9f3a", '));

        expect(verdict).toStrictEqual({ facts: { invalid: "not-json" }, outcome: "found" });
        expect(JSON.stringify(verdict)).not.toContain("GEHEIM");
    });

    it("is wrong when a member its standard requires is missing or of another type, named by the standard's own name", () => {
        expect(judge("oauth-server", answer(JSON.stringify({ issuer: ORIGIN })))).toStrictEqual({
            facts: { field: "response_types_supported", invalid: "member" },
            outcome: "found",
        });
        expect(judge("oauth-resource", answer(JSON.stringify({ authorization_servers: [ORIGIN] })))).toStrictEqual({
            facts: { field: "resource", invalid: "member" },
            outcome: "found",
        });
        expect(judge("api-catalog", answer(JSON.stringify({ linkset: {} })))).toStrictEqual({
            facts: { field: "linkset", invalid: "member" },
            outcome: "found",
        });
        expect(judge("ai-catalog", answer(JSON.stringify({ entries: [] })))).toStrictEqual({
            facts: { field: "specVersion", invalid: "member" },
            outcome: "found",
        });
        expect(judge("ucp", answer(JSON.stringify({ ucp: { version: "x" } })))).toStrictEqual({
            facts: { field: "ucp.services", invalid: "member" },
            outcome: "found",
        });
        // A profile of the first releases has no `payment_handlers` and is not wrong for that.
        expect(judge("ucp", answer(JSON.stringify({ ucp: { services: {}, version: "2026-01-11" } })))).toStrictEqual({ outcome: "found" });
        expect(judge("acp", answer(JSON.stringify({ protocol: { name: "acp", version: "2026-04-17" } })))).toStrictEqual({
            facts: { field: "protocol.supported_versions", invalid: "member" },
            outcome: "found",
        });
        // A2A: the members that version 1.0.0 and 0.3.0 both require.
        expect(judge("agent-card", answer(JSON.stringify({ capabilities: {}, name: "x", skills: [] })))).toStrictEqual({
            facts: { field: "description", invalid: "member" },
            outcome: "found",
        });
    });

    it("is no file, and no finding, when the answer is a JSON error object, an empty object, or a JSON value that is no object", () => {
        for (const [kind] of VALID) {
            expect(judge(kind, answer('{"error":"not found","status":404}')), kind).toStrictEqual({ outcome: "absent" });
            expect(judge(kind, answer("{}")), kind).toStrictEqual({ outcome: "absent" });
            expect(judge(kind, answer('{"message":"Not Found","code":404,"data":{"status":404}}')), kind).toStrictEqual({ outcome: "absent" });
            expect(judge(kind, answer("[]")), kind).toStrictEqual({ outcome: "absent" });
            expect(judge(kind, answer("null")), kind).toStrictEqual({ outcome: "absent" });
            expect(judge(kind, answer('"ok"')), kind).toStrictEqual({ outcome: "absent" });
            // Text that is not JSON and does not start like it is no file either.
            expect(judge(kind, answer("Not found")), kind).toStrictEqual({ outcome: "absent" });
        }
    });

    it("is no file for any other status, an HTML body, another media type, the site's page for a missing address, and an empty body", () => {
        for (const [kind, body] of VALID) {
            expect(judge(kind, answer(body, 404)), kind).toStrictEqual({ outcome: "absent" });
            expect(judge(kind, answer(body, 410)), kind).toStrictEqual({ outcome: "absent" });
            expect(judge(kind, answer(body, 204)), kind).toStrictEqual({ outcome: "absent" });
            expect(judge(kind, answer(body, 200, { "content-type": "text/html" })), kind).toStrictEqual({ outcome: "absent" });
            expect(judge(kind, answer(body, 200, { "content-type": "text/plain" })), kind).toStrictEqual({ outcome: "absent" });
            expect(judge(kind, answer(body, 200, {})), kind).toStrictEqual({ outcome: "absent" });
            expect(judge(kind, answer("<!doctype html><title>x</title>")), kind).toStrictEqual({ outcome: "absent" });
            expect(judge(kind, answer("<!doctype html><html><head><title>Nicht gefunden</title></head><body>", 200, JSON_HEADERS), SOFT), kind).toStrictEqual({
                outcome: "absent",
            });
            expect(judge(kind, answer("   ")), kind).toStrictEqual({ outcome: "absent" });
        }
    });

    it("is no file for a redirect, which is not followed, and a note only when it leaves the host", () => {
        expect(judge("oauth-server", answer("", 301, { location: "https://other.example/x" }))).toStrictEqual({ facts: { redirect: true }, outcome: "absent" });
        // To a page of the site (a trailing slash, the page every missing address goes to), or to its www twin, there is nothing to note.
        expect(judge("ucp", answer("", 302, { location: `${ORIGIN}/` }))).toStrictEqual({ outcome: "absent" });
        expect(judge("ucp", answer("", 301, { location: "/.well-known/ucp/" }))).toStrictEqual({ outcome: "absent" });
        expect(judge("ucp", answer("", 301, { location: "https://www.example.test/x" }))).toStrictEqual({ outcome: "absent" });
        expect(judge("ucp", answer("", 301, {}))).toStrictEqual({ outcome: "absent" });
    });

    it("is not tested for a refusal, a limit, a challenge page or a server error", () => {
        expect(judge("agent-card", answer("", 403))).toMatchObject({ outcome: "not-tested", reason: "access-refused" });
        expect(judge("agent-card", answer("", 401))).toMatchObject({ outcome: "not-tested", reason: "access-refused" });
        expect(judge("agent-card", answer("", 429))).toMatchObject({ outcome: "not-tested", reason: "rate-limited" });
        expect(judge("agent-card", answer("", 200, { "cf-mitigated": "challenge" }))).toMatchObject({ outcome: "not-tested", reason: "challenge-page" });
        expect(judge("agent-card", answer("", 502))).toMatchObject({ outcome: "not-tested", reason: "error" });
    });

    it("is never called wrong when the body was cut at the cap: a cut file is not tested", () => {
        expect(judge("agent-card", answer(CARD.slice(0, 40), 200, JSON_HEADERS, true))).toMatchObject({ outcome: "not-tested", reason: "truncated" });
    });

    it("is not read when it nests deeper than any document of these standards does, and the cost does not grow with the depth", () => {
        const deep = `${"[".repeat(50_000)}${"]".repeat(50_000)}`;
        const started = performance.now();

        expect(judge("api-catalog", answer(deep))).toMatchObject({ outcome: "not-tested", reason: "malformed" });
        expect(judge("api-catalog", answer(`{"linkset":${"[".repeat(41)}${"]".repeat(41)}}`))).toMatchObject({ outcome: "not-tested" });
        expect(performance.now() - started).toBeLessThan(1000);
    });

    it("keeps its verdict small whatever a hostile file holds: a huge array, a long string, many members", () => {
        const array = JSON.stringify({ linkset: Array.from({ length: 20_000 }, (_, index) => ({ anchor: `${ORIGIN}/${String(index)}` })) });
        const long = JSON.stringify({ issuer: "https://example.test/", response_types_supported: ["code"], x: "a".repeat(200_000) });
        const members = JSON.stringify(Object.fromEntries(Array.from({ length: 20_000 }, (_, index) => [`m${String(index)}`, 1])));
        const started = performance.now();

        expect(judge("api-catalog", answer(array))).toStrictEqual({ outcome: "found" });
        expect(judge("oauth-server", answer(long))).toStrictEqual({ outcome: "found" });
        expect(judge("oauth-server", answer(members))).toStrictEqual({ outcome: "absent" });
        expect(performance.now() - started).toBeLessThan(2000);
    });

    it("reads a member of a hostile document as its own property only", () => {
        // `__proto__` and `constructor` as members must not satisfy or break a path.
        expect(judge("oauth-server", answer('{"__proto__":{"issuer":"x"},"constructor":1,"issuer":"https://example.test"}'))).toStrictEqual({
            facts: { field: "response_types_supported", invalid: "member" },
            outcome: "found",
        });
        expect(judge("ucp", answer('{"ucp":{"__proto__":{"version":"x"}}}'))).toStrictEqual({
            facts: { field: "ucp.version", invalid: "member" },
            outcome: "found",
        });
    });
});

describe("the files that must match the address they were asked at", () => {
    const at = (kind: "oauth-resource" | "oauth-server", body: Record<string, unknown>) =>
        classifyAiFile(kind, answer(JSON.stringify(body)), undefined, { origin: ORIGIN, url: `${ORIGIN}/.well-known/${kind}` });

    it("accepts the issuer as the origin, with or without the closing slash (RFC 8414, 3.1 and 3.3)", () => {
        expect(at("oauth-server", { issuer: ORIGIN, response_types_supported: [] })).toStrictEqual({ outcome: "found" });
        expect(at("oauth-server", { issuer: `${ORIGIN}/`, response_types_supported: [] })).toStrictEqual({ outcome: "found" });
    });

    it("reports an issuer that is another address, has a path, a query, a fragment, another scheme or is no address", () => {
        for (const issuer of [
            "https://other.example",
            `${ORIGIN}/tenant`,
            `${ORIGIN}?x=1`,
            `${ORIGIN}/#a`,
            "http://example.test",
            "nonsense",
            "https://example.test:8443",
        ]) {
            expect(at("oauth-server", { issuer, response_types_supported: [] }), issuer).toStrictEqual({ facts: { mismatch: "issuer" }, outcome: "found" });
        }
    });

    it("takes a resource on the same origin as matching, with a path too, and reports one on another origin (RFC 9728, 3.3)", () => {
        expect(at("oauth-resource", { resource: ORIGIN })).toStrictEqual({ outcome: "found" });
        expect(at("oauth-resource", { resource: `${ORIGIN}/mcp` })).toStrictEqual({ outcome: "found" });
        expect(at("oauth-resource", { resource: "https://other.example" })).toStrictEqual({ facts: { mismatch: "resource" }, outcome: "found" });
    });

    it("keeps no value of the file in the verdict", () => {
        expect(JSON.stringify(at("oauth-server", { issuer: "https://geheim-9f3a.example", response_types_supported: [] }))).not.toContain("geheim");
    });
});

describe("the agent skills index", () => {
    const entry = (extra: Record<string, unknown> = {}) => {
        return {
            description: "Prüft Code.",
            digest: `sha256:${"a".repeat(64)}`,
            name: "code-review",
            type: "skill-md",
            url: "/.well-known/agent-skills/code-review/SKILL.md",
            ...extra,
        };
    };
    const index = (skills: unknown[], schema: string | null = SKILLS_SCHEMA) => JSON.stringify({ ...(schema !== null && { $schema: schema }), skills });
    const read = (body: string) =>
        classifyAiFile("skills-index", answer(body), undefined, { origin: ORIGIN, url: `${ORIGIN}/.well-known/agent-skills/index.json` });

    it("lists the skill files on its own host with their digest, origin and path only, at most three", () => {
        const verdict = read(
            index([
                entry(),
                entry({ name: "b", url: `${ORIGIN}/skills/b.md?token=abc#x` }),
                entry({ name: "c", url: "https://cdn.example/c.md" }),
                entry({ name: "d", url: "d/SKILL.md" }),
                entry({ name: "e", url: "e/SKILL.md" }),
                entry({ name: "f", url: "f/SKILL.md" }),
            ]),
        );

        expect(verdict.outcome).toBe("found");
        expect(verdict.skills?.map((skill) => skill.url)).toStrictEqual([
            `${ORIGIN}/.well-known/agent-skills/code-review/SKILL.md`,
            `${ORIGIN}/.well-known/agent-skills/d/SKILL.md`,
            `${ORIGIN}/.well-known/agent-skills/e/SKILL.md`,
        ]);
        expect(JSON.stringify(verdict)).not.toContain("token");
    });

    it("leaves out an archive, an entry without a valid digest, another scheme, and credentials in the address", () => {
        const verdict = read(
            index([
                entry({ type: "archive" }),
                entry({ digest: "sha256:zz" }),
                entry({ url: "http://example.test/a.md" }),
                entry({ url: "https://user:pw@example.test/a.md" }),
                entry({ url: `${ORIGIN}/${"a".repeat(400)}` }),
            ]),
        );

        expect(verdict.skills).toStrictEqual([]);
    });

    it("asks for no skill of an index of another version or of none, whose digests the check does not know", () => {
        expect(read(index([entry()], "https://schemas.agentskills.io/discovery/0.3.0/schema.json"))).toStrictEqual({ outcome: "found" });
        expect(read(index([entry()], null))).toStrictEqual({ outcome: "found" });
        // Such an index is checked for its `skills` array and nothing else.
        expect(read(index([{}], null))).toStrictEqual({ outcome: "found" });
    });

    it("is wrong when an entry of the version with digests lacks a member the draft requires", () => {
        expect(read(index([entry({ digest: undefined })]))).toStrictEqual({ facts: { field: "skills[].digest", invalid: "member" }, outcome: "found" });
        expect(read(index([entry({ url: 3 })]))).toStrictEqual({ facts: { field: "skills[].url", invalid: "member" }, outcome: "found" });
    });

    it("reads only the first hundred entries of a huge index", () => {
        const started = performance.now();
        const verdict = read(index([...Array.from({ length: 100 }, () => entry({ type: "archive" })), {}]));

        expect(verdict.outcome).toBe("found");
        expect(performance.now() - started).toBeLessThan(1000);
    });
});

describe("a skill file", () => {
    const BODY = "---\nname: code-review\n---\nPrüft Code.\n";
    const digest = createHash("sha256").update(BODY).digest("hex");
    const skill = (reply: ReturnType<typeof answer>, hash = digest) =>
        classifyAiFile("skill-file", reply, SOFT, { origin: ORIGIN, url: `${ORIGIN}/a.md` }, hash);

    it("matches the fingerprint of the index, or is reported as not matching", () => {
        expect(skill(answer(BODY, 200, { "content-type": "text/markdown" }))).toStrictEqual({ outcome: "found" });
        expect(skill(answer(`${BODY}x`, 200, { "content-type": "text/markdown" }))).toStrictEqual({ facts: { digest: "mismatch" }, outcome: "found" });
    });

    it("is no file to compare when it is missing, HTML, or the site's page for a missing address, and not tested when it was cut", () => {
        expect(skill(answer("", 404, {}))).toStrictEqual({ outcome: "absent" });
        expect(skill(answer("<html>", 200, { "content-type": "text/html" }))).toStrictEqual({ outcome: "absent" });
        expect(skill(answer("<!doctype html><html><head><title>Nicht gefunden</title></head>", 200, { "content-type": "text/plain" }))).toStrictEqual({
            outcome: "absent",
        });
        expect(skill(answer(BODY, 200, { "content-type": "text/markdown" }, true))).toMatchObject({ outcome: "not-tested", reason: "truncated" });
        expect(skill(answer("", 403, {}))).toMatchObject({ outcome: "not-tested" });
    });
});

describe("what looks like a key or a token", () => {
    const FAKE = {
        aws: `AKIA${"Q7WXK2MNB4TR9PLC".slice(0, 16)}`,
        github: `ghp_${"aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY3zA5".slice(0, 36)}`,
        google: `AIza${"SyB-q7Wx2Kmn4Tr9plCvH3dEfGhJk1LmN5o".slice(0, 35)}`,
        slack: `xoxb-${"4821937465021-7309184652837-Kd8Qw3ZpL5vNx2Mt7RbYc4Hf"}`,
        stripe: `sk_live_${"4eC39HqLyjWDarjtT1zdp7dc"}`,
    };

    it.each(Object.entries(FAKE))("names the kind of a %s credential and nothing else", (_, value) => {
        const kind = secretKindOf(`{"note":"x","key":"${value}"}`);

        expect(kind).toBeDefined();
        expect(JSON.stringify(kind)).not.toContain(value);
    });

    it("recognises a private key header followed by key material, and not the header alone", () => {
        const body = `-----BEGIN PRIVATE KEY-----\n${"MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7VJTUt9Us8cKj".repeat(2)}\n-----END PRIVATE KEY-----`;

        expect(secretKindOf(body)).toBe("private-key");
        expect(secretKindOf("-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----")).toBeUndefined();
        expect(secretKindOf("Verwende einen Schlüssel im Format -----BEGIN RSA PRIVATE KEY----- und lege ihn nie ab.")).toBeUndefined();
    });

    it("does not match a documentation placeholder, a filler, a word like password or an ordinary identifier", () => {
        for (const text of [
            "AKIAIOSFODNN7EXAMPLE",
            "ghp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
            "ghp_000000000000000000000000000000000000",
            "sk_live_YOUR_STRIPE_SECRET_KEY_HERE",
            "sk_live_xxxxxxxxxxxxxxxxxxxxxxxx",
            "sk-ant-api03-your-key-goes-here-your-key-goes-here-your-key",
            "AIzaSyDUMMYDUMMYDUMMYDUMMYDUMMYDUMMYDUM",
            "xoxb-your-slack-bot-token-placeholder-value",
            "password: hunter2",
            "secret = abcdefghijklmnopqrstuvwxyz0123456789",
            "urn:air:example.com:mcp:weather",
            "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl",
        ]) {
            expect(secretKindOf(text), text).toBeUndefined();
        }
    });

    it("finds a real value after a placeholder, and costs little on a hostile file", () => {
        expect(secretKindOf(`AKIAIOSFODNN7EXAMPLE ${FAKE.aws}`)).toBe("aws-access-key");

        const started = performance.now();
        const hostile = `${"AKIA".repeat(60_000)} ${"-----BEGIN PRIVATE KEY-----".repeat(5000)} ${"xoxb-".repeat(40_000)} ${"sk_live_".repeat(30_000)}`;

        expect(secretKindOf(hostile)).toBeUndefined();
        expect(performance.now() - started).toBeLessThan(2000);
    });
});
