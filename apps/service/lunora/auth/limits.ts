/**
 * The per-address limits on the sign-in kit's routes: the rule data and the pure helpers that turn it into what better-auth takes. `lunora/auth/index.ts` hands
 * them to `authOptions` (`rateLimit.customRules`, `advanced.ipAddress`, the pruning plugin) and re-exports the names below, so a caller keeps one place to import from.
 * Nothing here reads the environment beyond the one flag `authRateLimitRules` is given, and nothing imports from `index.ts`.
 */
import { getIP } from "better-auth/api";

import { OAUTH_REGISTER_PATH, OAUTH_TOKEN_PATH } from "../mcp/catalog.js";

/**
 * The per-address limits of the three routes behind the bot check (`window` in seconds). better-auth keeps them in D1, keyed by address and path, so they hold across
 * isolates. They replace its built-in burst rules for these paths (3 per 10 s for sign-up and sign-in, 3 per 60 s for a reset), which let one address sign up about a
 * thousand times an hour. Sign-up has the most room because several invitees can sit behind one office address; a reset mails someone, so it has the least.
 */
export const AUTH_RATE_LIMITS = {
    "/request-password-reset": { max: 5, window: 600 },
    "/sign-in/email": { max: 10, window: 60 },
    "/sign-up/email": { max: 10, window: 600 },
} as const;

/** The header Cloudflare sets to the visitor's address; a client cannot forge it. Not `x-forwarded-for`, which a client can send. */
export const CLIENT_IP_HEADERS = ["cf-connecting-ip"];

/**
 * `customRules` for {@link AUTH_RATE_LIMITS}. A development stack (`WORKER_ENV=development`) is not limited, like the bot check. Without a resolvable address (a call
 * that did not come through Cloudflare) the allowance is 100 times larger, as @lunora/auth does for its own catch-all rule: everyone would otherwise share one bucket.
 * Every other path keeps better-auth's defaults and @lunora/auth's catch-all rule.
 *
 * The registration and the token exchange of the MCP sign-in are not counted here but in front of the app (`lib/address-limit.ts`). A hosted
 * assistant sends them for all its users from a few addresses, and this store is wrong for such an address: a counter starts again only after a
 * whole window without a request, so under steady traffic any maximum ends in a minute in which nobody can connect or refresh.
 */
export const authRateLimitRules = (env: { WORKER_ENV?: string }): Record<string, (request: Request) => { max: number; window: number } | false> => ({
    [OAUTH_REGISTER_PATH]: () => false,
    [OAUTH_TOKEN_PATH]: () => false,
    ...Object.fromEntries(
        Object.entries(AUTH_RATE_LIMITS).map(([path, rule]) => [
            path,
            (request: Request) => {
                if (env.WORKER_ENV === "development") {
                    return false;
                }

                return getIP(request, { advanced: { ipAddress: { ipAddressHeaders: CLIENT_IP_HEADERS } } }) === null ? { max: rule.max * 100, window: rule.window } : { ...rule };
            },
        ]),
    ),
});

/**
 * Makes better-auth's counter pruning see the windows of {@link AUTH_RATE_LIMITS}. Its database store deletes every counter older than the longest window it
 * knows of (`getConfiguredRateLimitWindows`), and that list only holds windows of object-shaped `customRules` and of plugin `rateLimit` rules. Ours are functions
 * (the development exemption, the no-address allowance), so without this the longest known window is 60 s and a counter rolling over on any other path wipes the
 * 600 s sign-up and reset counters of every address. The rule never matches a path (`pathMatcher` is always false), so it limits nothing itself.
 */
export const rateLimitWindowsPlugin = {
    id: "lanthari-rate-limit-windows",
    rateLimit: [{ max: 1, pathMatcher: () => false, window: Math.max(...Object.values(AUTH_RATE_LIMITS).map((rule) => rule.window)) }],
} satisfies { id: string; rateLimit: { max: number; pathMatcher: (path: string) => boolean; window: number }[] };
