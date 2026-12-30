import { describe, expect, it } from "vitest";

import type { Transport, TransportRequest, TransportResponse } from "@/lib/site-check/fetch.server";
import { derivedMapUrl, isSourceMap, sourceMapReferences } from "@/lib/site-check/probe/script-secrets";
import { probeScriptScan, probeScripts } from "@/lib/site-check/probe/script-secrets.server";
import { page } from "@/lib/site-check/rules/seo/fixtures";
import { scriptSecretsIn, secretKindOf } from "@/lib/site-check/probe/secrets";

const ORIGIN = "https://example.test";
const resolve = async () => [{ address: "93.184.216.34", family: 4 }];

const fake = (answers: Record<string, { body: string; status?: number }>) => {
    const requests: TransportRequest[] = [];
    const transport: Transport = async (request) => {
        requests.push(request);
        const reply = answers[request.url.pathname];
        const body = Buffer.from(reply?.body ?? "not found");
        const response: TransportResponse = {
            body: (async function* generate() {
                yield body;
            })(),
            headers: { "content-type": "text/plain" },
            status: reply?.status ?? (reply === undefined ? 404 : 200),
        };

        return response;
    };

    return { requests, transport };
};

describe("script secrets", () => {
    it("finds fixed formats and generic named assignments with their line", () => {
        const text =
            'const a = 1;\nconst token = "ghp_QwRtYpLkJhGfDsAzXcVbNm1029384756AbCd";\nconst password = "Zq8vN2mK4pX9wTb7";\nconst hint = "your-api-key-placeholder";'; // secret-scanner:allow -- made up for the test, no credential.
        const hits = scriptSecretsIn(text);

        expect(hits).toStrictEqual([
            { kind: "github-token", line: 2 },
            { kind: "generic-secret", line: 3 },
        ]);
        expect(secretKindOf("ghp_QwRtYpLkJhGfDsAzXcVbNm1029384756AbCd")).toBe("github-token"); // secret-scanner:allow -- made up for the test, no credential.
    });

    it("ignores placeholders and short values", () => {
        expect(scriptSecretsIn('const password = "example-password"; const token = "short";')).toStrictEqual([]); // secret-scanner:allow -- made up for the test, no credential.
    });

    it("reads source map references and derives the .map address", () => {
        expect(sourceMapReferences(`${ORIGIN}/js/app.js`, "//# sourceMappingURL=app.js.map")).toStrictEqual([`${ORIGIN}/js/app.js.map`]);
        expect(sourceMapReferences(`${ORIGIN}/js/app.js`, "//# sourceMappingURL=data:application/json;base64,aa")).toStrictEqual([]);
        expect(sourceMapReferences(`${ORIGIN}/js/app.js`, "//# sourceMappingURL=https://other.test/app.js.map")).toStrictEqual([]);
        expect(derivedMapUrl(`${ORIGIN}/js/app.js?v=2`, ORIGIN)).toBe(`${ORIGIN}/js/app.js.map`);
    });

    it("recognises a source map JSON object", () => {
        expect(isSourceMap('{"version":3,"sources":["a.js"]}')).toBe(true);
        expect(isSourceMap('{"version":3,"sources":[]}')).toBe(false);
        expect(isSourceMap('{"version":3}')).toBe(false);
        expect(isSourceMap("not json")).toBe(false);
    });
});

describe("probeScripts", () => {
    it("reads same-origin scripts, reports secret kinds without values, and finds reachable maps", async () => {
        const server = fake({
            "/js/app.js": { body: 'const token = "ghp_QwRtYpLkJhGfDsAzXcVbNm1029384756AbCd";\n//# sourceMappingURL=app.js.map' }, // secret-scanner:allow -- made up for the test, no credential.
            "/js/app.js.map": { body: '{"version":3,"sources":["src/app.ts"],"sourcesContent":["x"]}' },
        });

        const probe = await probeScripts(ORIGIN, [`${ORIGIN}/js/app.js`, "https://other.test/third.js"], { fetch: { resolve, transport: server.transport } });

        expect(probe).toStrictEqual({
            entries: [{ outcome: "found", path: `${ORIGIN}/js/app.js`, secrets: [{ kind: "github-token", line: 1 }] }],
            origin: ORIGIN,
            sourceMaps: [{ map: `${ORIGIN}/js/app.js.map`, script: `${ORIGIN}/js/app.js` }],
        });
        expect(server.requests.map((request) => request.url.pathname)).toStrictEqual(["/js/app.js", "/js/app.js.map"]);
        expect(JSON.stringify(probe)).not.toContain("ghp_");
    });

    it("derives a .map address when the script has no comment and skips a non-map answer", async () => {
        const server = fake({
            "/js/site.js": { body: "console.log(1)" },
            "/js/site.js.map": { body: "<html>not a map</html>", status: 200 },
        });

        const probe = await probeScripts(ORIGIN, [`${ORIGIN}/js/site.js`], { fetch: { resolve, transport: server.transport } });

        expect(probe).toMatchObject({ sourceMaps: [] });
        expect(server.requests.map((request) => request.url.pathname)).toStrictEqual(["/js/site.js", "/js/site.js.map"]);
    });

    it("reads a source map larger than the script cap and reports it", async () => {
        const largeMap = `{"version":3,"sources":["app.ts"],"sourcesContent":["${"x".repeat(300_000)}"]}`;
        const server = fake({
            "/js/app.js": { body: "//# sourceMappingURL=app.js.map\n" },
            "/js/app.js.map": { body: largeMap },
        });

        const probe = await probeScripts(ORIGIN, [`${ORIGIN}/js/app.js`], { fetch: { resolve, transport: server.transport } });

        expect(probe).toMatchObject({ sourceMaps: [{ map: `${ORIGIN}/js/app.js.map`, script: `${ORIGIN}/js/app.js` }] });
    });

    it("resolves a relative script address against the start page, not the origin", async () => {
        const server = fake({ "/app/js/app.js": { body: 'const password = "Zq8vN2mK4pX9wTb7";' } }); // secret-scanner:allow -- made up for the test, no credential.
        const start = page('<script src="js/app.js"></script>', { finalUrl: `${ORIGIN}/app/index.html`, role: "start", url: `${ORIGIN}/app/index.html` });
        const probe = await probeScriptScan({ origin: ORIGIN, pages: [start] }, { fetch: { resolve, transport: server.transport } });

        expect(server.requests.map((request) => request.url.pathname)).toContain("/app/js/app.js");
        expect(server.requests[0]?.url.pathname).toBe("/app/js/app.js");
        expect(probe).toMatchObject({ entries: [{ outcome: "found", path: `${ORIGIN}/app/js/app.js`, secrets: [{ kind: "generic-secret", line: 1 }] }] });
    });
});
