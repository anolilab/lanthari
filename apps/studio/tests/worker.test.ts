import { generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";

import { type Env, handle, passedAccess } from "../src/worker.js";

const TEAM = "team.example.cloudflareaccess.com";
const AUD = "aud-of-the-studio";

let privateKey: CryptoKey;
let publicKey: CryptoKey;

beforeAll(async () => {
    ({ privateKey, publicKey } = await generateKeyPair("RS256"));
});

const sign = (claims: { aud?: string; iss?: string; exp?: string } = {}): Promise<string> =>
    new SignJWT({})
        .setProtectedHeader({ alg: "RS256" })
        .setAudience(claims.aud ?? AUD)
        .setIssuer(claims.iss ?? `https://${TEAM}`)
        .setExpirationTime(claims.exp ?? "5m")
        .sign(privateKey);

const keys = () => async () => publicKey;

const seen: Request[] = [];
const fetcher = (name: string): Fetcher => ({ fetch: async (input: Request) => (seen.push(input), new Response(name)) }) as unknown as Fetcher;
const env = (over: Partial<Env> = {}): Env => ({
    ACCESS_AUD: AUD,
    ACCESS_TEAM_DOMAIN: TEAM,
    ASSETS: fetcher("assets"),
    LANTHARI: fetcher("app"),
    STUDIO_ADMIN_TOKEN: "worker-token",
    ...over,
});
const request = (path: string, headers: Record<string, string> = {}, init: RequestInit = {}): Request =>
    new Request(`https://studio.example.com${path}`, { ...init, headers });

describe("passedAccess", () => {
    it("accepts a token signed for this application", async () => {
        expect(await passedAccess(request("/", { "cf-access-jwt-assertion": await sign() }), env(), keys)).toBe(true);
    });

    it.each([
        ["no token", undefined],
        ["another audience", () => sign({ aud: "someone-else" })],
        ["another issuer", () => sign({ iss: "https://evil.example.com" })],
        ["an expired token", () => sign({ exp: "-1m" })],
    ])("refuses %s", async (_name, make) => {
        const headers: Record<string, string> = make === undefined ? {} : { "cf-access-jwt-assertion": await make() };
        expect(await passedAccess(request("/", headers), env(), keys)).toBe(false);
    });

    it("refuses everything while the audience is not configured", async () => {
        expect(await passedAccess(request("/", { "cf-access-jwt-assertion": await sign() }), env({ ACCESS_AUD: "" }), keys)).toBe(false);
    });
});

describe("handle", () => {
    it("answers 403 without reaching the page or the app", async () => {
        seen.length = 0;
        const response = await handle(request("/_lunora/admin/functions"), env(), keys);
        expect(response.status).toBe(403);
        expect(seen).toHaveLength(0);
    });

    it("replaces the token of a query string and leaves other parameters alone", async () => {
        seen.length = 0;
        await handle(request("/_lunora/admin/stream?shard=a&token=added-by-the-worker", { "cf-access-jwt-assertion": await sign() }), env(), keys);
        const url = new URL(seen[0].url);
        expect(url.searchParams.get("token")).toBe("worker-token");
        expect(url.searchParams.get("shard")).toBe("a");
    });

    describe("the live connection", () => {
        const minting = (reply: () => Response): Fetcher =>
            ({
                fetch: async (input: Request) => (seen.push(input), new URL(input.url).pathname === "/_lunora/admin/ws-token" ? reply() : new Response("app")),
            }) as unknown as Fetcher;
        const minted = () => Response.json({ expiresAtMs: Date.now() + 60_000, token: "minted-by-the-app" });
        const withRoot = (reply: () => Response = minted): Env => env({ LANTHARI: minting(reply), STUDIO_LIVE_TOKEN: "live-token" });
        const bearerOf = (index: number): string | null => seen[index].headers.get("authorization");

        it("tells the console a stand-in token without asking the app, so no real one reaches the browser", async () => {
            seen.length = 0;
            const response = await handle(
                request("/_lunora/admin/ws-token", { "cf-access-jwt-assertion": await sign() }, { method: "POST" }),
                withRoot(),
                keys,
            );
            const body = (await response.json()) as { expiresAtMs: number; token: string };

            expect(seen).toHaveLength(0);
            expect(body.token).toBe("added-by-the-worker");
            expect(body.expiresAtMs).toBeGreaterThan(Date.now());
        });

        it("mints a real token when the socket opens and puts it on the socket's address; the live token goes only to the mint call", async () => {
            seen.length = 0;
            await handle(
                request("/_lunora/ws?token=added-by-the-worker&shard=a", { "cf-access-jwt-assertion": await sign(), upgrade: "websocket" }),
                withRoot(),
                keys,
            );

            expect(seen).toHaveLength(2);
            expect(new URL(seen[0].url).pathname).toBe("/_lunora/admin/ws-token");
            expect(seen[0].method).toBe("POST");
            expect(bearerOf(0)).toBe("Bearer live-token");
            const socket = new URL(seen[1].url);
            expect(socket.pathname).toBe("/_lunora/ws");
            expect(socket.searchParams.get("token")).toBe("minted-by-the-app");
            expect(socket.searchParams.get("shard")).toBe("a");
            expect(bearerOf(1)).toBe("Bearer worker-token");
            expect(seen[1].url).not.toContain("live-token");
        });

        it("uses the live token for nothing else", async () => {
            seen.length = 0;
            const headers = { "cf-access-jwt-assertion": await sign() };
            await handle(request("/_lunora/admin/functions", headers), withRoot(), keys);
            await handle(request("/_lunora/admin/tokens", headers, { method: "POST" }), withRoot(), keys);
            await handle(request("/_lunora/ws/reauth", headers, { method: "POST" }), withRoot(), keys);

            expect(seen.map((r) => r.headers.get("authorization"))).toEqual(["Bearer worker-token", "Bearer worker-token", "Bearer worker-token"]);
        });

        it("answers 502 and opens nothing when the app will not mint", async () => {
            seen.length = 0;
            const response = await handle(
                request("/_lunora/ws?token=added-by-the-worker", { "cf-access-jwt-assertion": await sign(), upgrade: "websocket" }),
                withRoot(() => new Response("no", { status: 403 })),
                keys,
            );

            expect(response.status).toBe(502);
            expect(seen).toHaveLength(1);
            expect(new URL(seen[0].url).pathname).toBe("/_lunora/admin/ws-token");
        });

        it("mints nothing for a request that is not the console's own", async () => {
            seen.length = 0;
            const response = await handle(
                request("/_lunora/ws?token=x", { "cf-access-jwt-assertion": await sign(), origin: "https://evil.example.com", upgrade: "websocket" }),
                withRoot(),
                keys,
            );

            expect(response.status).toBe(403);
            expect(seen).toHaveLength(0);
        });

        it("changes nothing while no live token is set: the mint call and the socket both carry the named token", async () => {
            seen.length = 0;
            const headers = { "cf-access-jwt-assertion": await sign() };
            await handle(request("/_lunora/admin/ws-token", headers, { method: "POST" }), env(), keys);
            await handle(request("/_lunora/ws?token=added-by-the-worker", { ...headers, upgrade: "websocket" }), env(), keys);

            expect(bearerOf(0)).toBe("Bearer worker-token");
            expect(new URL(seen[1].url).searchParams.get("token")).toBe("worker-token");
        });
    });

    it.each([
        ["a cross-site request", { "sec-fetch-site": "cross-site" }],
        ["a same-site request from another subdomain", { "sec-fetch-site": "same-site" }],
        ["a typed-in address", { "sec-fetch-site": "none" }],
        ["a foreign Origin without Fetch Metadata", { origin: "https://evil.example.com" }],
        ["a WebSocket upgrade from another origin", { origin: "https://evil.example.com", upgrade: "websocket" }],
    ] as [string, Record<string, string>][])("refuses %s to the app's routes without adding the token", async (_name, extra) => {
        seen.length = 0;
        const response = await handle(request("/_lunora/admin/functions", { "cf-access-jwt-assertion": await sign(), ...extra }), env(), keys);
        expect(response.status).toBe(403);
        expect(seen).toHaveLength(0);
    });

    it("accepts the console's own requests, and clients that send no browser headers", async () => {
        seen.length = 0;
        const jwt = await sign();
        const own: Record<string, string>[] = [
            { "sec-fetch-site": "same-origin" },
            { "sec-fetch-site": "same-origin", origin: "https://studio.example.com" },
            {},
        ];
        for (const extra of own) {
            expect((await handle(request("/_lunora/admin/functions", { "cf-access-jwt-assertion": jwt, ...extra }), env(), keys)).status).toBe(200);
        }
        expect(seen).toHaveLength(3);
    });

    it("answers 503 for the app's routes while the Worker has no admin token", async () => {
        seen.length = 0;
        const response = await handle(request("/_lunora/admin/functions", { "cf-access-jwt-assertion": await sign() }), env({ STUDIO_ADMIN_TOKEN: "" }), keys);
        expect(response.status).toBe(503);
        expect(seen).toHaveLength(0);
    });

    it("serves the page for any other path", async () => {
        const response = await handle(request("/tables", { "cf-access-jwt-assertion": await sign() }), env(), keys);
        expect(await response.text()).toBe("assets");
    });

    it("forwards /_lunora/ to the app with the Worker's bearer, replacing the page's, and without cookies or Access headers", async () => {
        seen.length = 0;
        const response = await handle(
            request(
                "/_lunora/admin/functions?x=1",
                { authorization: "Bearer t", cookie: "CF_Authorization=a", "cf-access-jwt-assertion": await sign(), origin: "https://studio.example.com" },
                { method: "POST", body: "{}" },
            ),
            env(),
            keys,
        );
        expect(await response.text()).toBe("app");
        const [forwarded] = seen;
        expect(new URL(forwarded.url).pathname + new URL(forwarded.url).search).toBe("/_lunora/admin/functions?x=1");
        expect(forwarded.method).toBe("POST");
        expect(forwarded.headers.get("authorization")).toBe("Bearer worker-token");
        for (const name of ["cookie", "cf-access-jwt-assertion", "origin"]) {
            expect(forwarded.headers.get(name)).toBeNull();
        }
    });
});
