import { createRemoteJWKSet, jwtVerify } from "jose";
import type { JWTVerifyGetKey } from "jose";

export interface Env {
    /** The built Studio page. */
    ASSETS: Fetcher;
    /** The app Worker, reached through a service binding: the browser only ever talks to this host. */
    LANTHARI: Fetcher;
    /** The Zero Trust team domain, e.g. `team.cloudflareaccess.com`. */
    ACCESS_TEAM_DOMAIN: string;
    /** The audience tag of the Access application that protects this host. */
    ACCESS_AUD: string;
    /** A named admin token of the app (`lunora admin-token create studio --prod`), a secret of this Worker. */
    STUDIO_ADMIN_TOKEN: string;
    /**
     * A named admin token of the app with the one scope `studio:live` (`lunora admin-token create studio-live --scope studio:live --prod`), a secret
     * of this Worker. The app lets a token with that scope mint the short-lived token that opens the console's live connection, and nothing else.
     * The Worker mints it itself when the console opens that connection, over the service binding: neither this token nor the minted one reaches
     * the browser, and this token is used for nothing else. Without it the console works without live updates. (It was the app's root token under
     * the name `STUDIO_ROOT_TOKEN` until 2026-12-19; the root token is no longer held here.)
     */
    STUDIO_LIVE_TOKEN?: string;
}

/** The origin the forwarded request claims; a service binding routes by the binding, not by this host. */
const APP_ORIGIN = "https://app.internal";

/** Where the console asks for the token its live connection opens with. */
const MINT_PATH = "/_lunora/admin/ws-token";

/** The live connection itself. */
const SOCKET_PATH = "/_lunora/ws";

/** What the console is told when it asks for a live-connection token: a stand-in, replaced by a real one when the connection opens. */
const PLACEHOLDER_LIFETIME_MS = 300_000;

/** A real live-connection token from the app, minted with the root token; `undefined` when the app refuses or answers oddly. */
const mintSocketToken = async (env: Env): Promise<string | undefined> => {
    try {
        const response = await env.LANTHARI.fetch(
            new Request(new URL(MINT_PATH, APP_ORIGIN), { headers: { authorization: `Bearer ${env.STUDIO_LIVE_TOKEN as string}` }, method: "POST" }),
        );
        if (!response.ok) {
            return undefined;
        }
        const body = (await response.json()) as { token?: unknown };
        return typeof body.token === "string" && body.token.length > 0 ? body.token : undefined;
    } catch {
        return undefined;
    }
};

const keySets = new Map<string, JWTVerifyGetKey>();

const keysFor = (teamDomain: string): JWTVerifyGetKey => {
    let keys = keySets.get(teamDomain);
    if (keys === undefined) {
        keys = createRemoteJWKSet(new URL(`https://${teamDomain}/cdn-cgi/access/certs`));
        keySets.set(teamDomain, keys);
    }
    return keys;
};

/** Whether the request carries a valid Access token for this application. Fails closed when the Worker is not configured. */
export const passedAccess = async (request: Request, env: Env, keys: (teamDomain: string) => JWTVerifyGetKey = keysFor): Promise<boolean> => {
    const token = request.headers.get("cf-access-jwt-assertion");
    if (token === null || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) {
        return false;
    }
    try {
        await jwtVerify(token, keys(env.ACCESS_TEAM_DOMAIN), { audience: env.ACCESS_AUD, issuer: `https://${env.ACCESS_TEAM_DOMAIN}` });
        return true;
    } catch {
        return false;
    }
};

/**
 * The request for the app: same method and body, none of the Studio host's cookies or Access headers, and the admin bearer of this
 * Worker in place of whatever the page sent. The browser never holds the token; the page only needs some value to render.
 */
const forwarded = (request: Request, url: URL, token: string, socketToken?: string): Request => {
    const headers = new Headers(request.headers);
    for (const name of ["cookie", "cf-access-jwt-assertion", "cf-access-authenticated-user-email", "origin", "referer"]) {
        headers.delete(name);
    }
    headers.set("authorization", `Bearer ${token}`);
    // The console's streams carry the token in the query string (a browser cannot set a header on those): replace it as well. The live
    // connection gets the one the Worker minted for it.
    const target = new URL(`${url.pathname}${url.search}`, APP_ORIGIN);
    if (target.searchParams.has("token")) {
        target.searchParams.set("token", socketToken ?? token);
    }
    return new Request(target, new Request(request, { headers }));
};

/**
 * The Access cookie travels with any request the browser makes to this host, so a page on another site could make the browser call
 * `/_lunora/*` and have the Worker add the admin token. Only the console itself may: a browser states where a request comes from
 * (`Sec-Fetch-Site`, and `Origin` on a WebSocket upgrade). A client that sends neither is not a browser acting for a page.
 */
const fromThisOrigin = (request: Request, url: URL): boolean => {
    const site = request.headers.get("sec-fetch-site");
    if (site !== null && site !== "same-origin") {
        return false;
    }
    const origin = request.headers.get("origin");
    return origin === null || origin === url.origin;
};

export const handle = async (request: Request, env: Env, keys?: (teamDomain: string) => JWTVerifyGetKey): Promise<Response> => {
    if (!(await passedAccess(request, env, keys))) {
        return new Response("Forbidden", { headers: { "cache-control": "no-store" }, status: 403 });
    }
    const url = new URL(request.url);
    if (url.pathname.startsWith("/_lunora/")) {
        if (!fromThisOrigin(request, url)) {
            return new Response("Forbidden", { headers: { "cache-control": "no-store" }, status: 403 });
        }
        if (!env.STUDIO_ADMIN_TOKEN) {
            return new Response("The Studio has no admin token.", { headers: { "cache-control": "no-store" }, status: 503 });
        }
        if (env.STUDIO_LIVE_TOKEN) {
            // The console asks for a live-connection token and puts it on the socket's address. It gets a stand-in; the real one is minted
            // here, when the socket opens, and never leaves this Worker.
            if (request.method === "POST" && url.pathname === MINT_PATH) {
                return Response.json(
                    { expiresAtMs: Date.now() + PLACEHOLDER_LIFETIME_MS, token: "added-by-the-worker" },
                    { headers: { "cache-control": "no-store" } },
                );
            }
            if (url.pathname === SOCKET_PATH) {
                const socketToken = await mintSocketToken(env);
                if (socketToken === undefined) {
                    return new Response("The app did not give a live-connection token.", { headers: { "cache-control": "no-store" }, status: 502 });
                }
                return env.LANTHARI.fetch(forwarded(request, url, env.STUDIO_ADMIN_TOKEN, socketToken));
            }
        }
        return env.LANTHARI.fetch(forwarded(request, url, env.STUDIO_ADMIN_TOKEN));
    }
    return env.ASSETS.fetch(request);
};

export default { fetch: (request: Request, env: Env) => handle(request, env) } satisfies ExportedHandler<Env>;
