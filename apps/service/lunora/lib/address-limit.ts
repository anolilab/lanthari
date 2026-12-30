/**
 * The per-address limits in front of `/mcp`, its server card, `/api/v1`, and the registration and token exchange of the MCP sign-in
 * (`lunora/server.ts`). These routes turn a credential into an identity or write a row before any handler runs, so an anonymous flood costs a
 * lookup or a signature check each; the Workers rate limiters (`wrangler.jsonc` `ratelimits`) count them without storage, in fixed minutes.
 *
 * A hosted assistant sends the requests of all its users from a few addresses. So three limits, not one (`LIMITS`): a request to `/mcp` with an access
 * token and the token exchange share a high ceiling, a registration has its own, and everything else keeps the low one. What one person may
 * do is counted by person, not here (`AGENT_LIMITS.tokenRequestsPerMinute`). The assistants' address ranges are not listed: they change.
 *
 * A deployed worker without the binding answers 503 instead of letting the requests through: the other counter that exists,
 * `abuse.take`, is a root-shard Durable Object write per key and window, so using it here would turn an anonymous flood into
 * writes on the one shard every signed-in user needs. Development (`WORKER_ENV=development`) and the test runner stay open, as the
 * per-person limits still apply once the credential is known.
 */
import { API_PREFIX_PATH } from "../api/catalog.js";
import { isMcpEnabled, MCP_PATH, OAUTH_REGISTER_PATH, OAUTH_TOKEN_PATH } from "../mcp/catalog.js";
import type { McpAuthEnv } from "../mcp/catalog.js";
import { SERVER_CARD_PATH } from "../mcp/server-card.js";
import { addressKey } from "./address-key.js";

export interface RateLimitBinding {
    limit: (input: { key: string }) => Promise<{ success: boolean }>;
}

/** The binding that counts each kind of request. `tests/unit/address-limit.test.ts` holds the names equal to `wrangler.jsonc`. */
export const LIMITS = {
    api: "MCP_RATE_LIMITER",
    card: "MCP_RATE_LIMITER",
    hosted: "MCP_HOSTED_RATE_LIMITER",
    mcp: "MCP_RATE_LIMITER",
    register: "MCP_REGISTER_RATE_LIMITER",
    token: "MCP_HOSTED_RATE_LIMITER",
} as const;

export interface LimitEnv extends McpAuthEnv, Partial<Record<(typeof LIMITS)[keyof typeof LIMITS], RateLimitBinding>> {
    WORKER_ENV?: string;
}

type Route = keyof typeof LIMITS;

/** Where the auth server is mounted. */
const AUTH_PREFIX = "/api/auth";

const routeOf = (request: Request): Route | undefined => {
    // Without a trailing slash, as the auth server reads its paths: `/oauth2/token/` is the same route there.
    const pathname = new URL(request.url).pathname.replace(/\/+$/u, "");

    if (pathname === MCP_PATH) {
        // As `mcp/identity.ts` reads it: with `x-api-key` the request is a personal token's, which no hosted assistant sends.
        return !request.headers.get("x-api-key") && /^Bearer\s+\S+/iu.test(request.headers.get("authorization") ?? "") ? "hosted" : "mcp";
    }

    if (pathname === `${AUTH_PREFIX}${OAUTH_REGISTER_PATH}`) {
        return "register";
    }

    if (pathname === `${AUTH_PREFIX}${OAUTH_TOKEN_PATH}`) {
        return "token";
    }

    if (pathname === SERVER_CARD_PATH) {
        return "card";
    }

    return pathname === API_PREFIX_PATH || pathname.startsWith(`${API_PREFIX_PATH}/`) ? "api" : undefined;
};

const answer = (route: Route, status: 429 | 503): Response => {
    const [code, message] = status === 429 ? (["rate_limited", "too many requests from this address"] as const) : (["unavailable", "this deployment has no request limit configured"] as const);
    const headers: Record<string, string> = status === 429 ? { "retry-after": "60" } : { "cache-control": "no-store" };

    return route === "api" ? Response.json({ error: { code, message } }, { headers, status }) : Response.json({ error: code }, { headers, status });
};

let announced = false;

/** `undefined` to let the request go on; otherwise the answer (429 over the limit, 503 for a deployed worker without the binding). */
export const limitByAddress = async (request: Request, env: LimitEnv): Promise<Response | undefined> => {
    const route = routeOf(request);

    // The MCP server off: `/mcp` and its card answer 404 below, never 503. The API has its own keys and does not depend on the flag.
    if (route === undefined || (route !== "api" && !isMcpEnabled(env))) {
        return undefined;
    }

    const limiter = env[LIMITS[route]];

    if (limiter === undefined) {
        if (env.WORKER_ENV === "development") {
            return undefined;
        }

        if (!announced) {
            announced = true;
            // eslint-disable-next-line no-console -- once per isolate: a deployment without its limiter refuses these routes
            console.error(`[limit] ${LIMITS[route]} is not bound: the routes it counts (/mcp, its server card, /api/v1, the MCP sign-in) answer 503 until wrangler.jsonc \`ratelimits\` is deployed`);
        }

        return answer(route, 503);
    }

    const address = addressKey(request.headers.get("cf-connecting-ip") ?? "local");
    const { success } = await limiter.limit({ key: route === "mcp" ? address : `${route}:${address}` });

    return success ? undefined : answer(route, 429);
};
