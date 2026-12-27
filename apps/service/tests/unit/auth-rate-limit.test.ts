import { createAuth } from "@lunora/auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { describe, expect, it, vi } from "vitest";

import { limitByAddress } from "../../lunora/lib/address-limit";
import { AuthActionError, mapAuthError } from "../../lunora/auth-ui/core/map-error";
import authLocalization from "../../src/lib/intl/auth-localization";

/*
 * The per-address limits on sign-up, sign-in and password reset (`AUTH_RATE_LIMITS` in `lunora/auth/index.ts`). The rules are taken from `authOptions(env)` and run
 * inside the real `createAuth` of @lunora/auth (which turns the limiter on) over an in-memory database; the address comes from `cf-connecting-ip`. What is NOT covered:
 * the D1 store itself (`incrementOne` on a real database) and Cloudflare setting the header.
 */

vi.mock("lunorash/runtime", () => ({ createShardClient: () => ({ call: async () => null }) }));
vi.mock("@lunora/mail", () => ({ createMailerFromEnv: () => ({ send: async () => undefined }) }));

const { authOptions, AUTH_RATE_LIMITS, authRateLimitRules } = await import("../../lunora/auth/index");

const SECRET = "a-secret-long-enough-for-the-test-instance-1234"; // secret-scanner:allow -- a made-up secret for the test auth instance, no credential.
const PASSWORD = "Test-Passw0rd-1!"; // secret-scanner:allow -- a made-up password for the test sign-up, no credential.

type Env = Parameters<typeof authOptions>[0];

const envOf = (extra: Record<string, string> = {}) => ({ BETTER_AUTH_SECRET: SECRET, DB: {}, MAIL_FROM: "service@example.com", SHARD: {}, ...extra }) as unknown as Env;

const instance = (extra: Record<string, string> = {}, override: Record<string, unknown> = {}) => {
    const database: Record<string, Record<string, unknown>[]> = { account: [], rateLimit: [], session: [], user: [], verification: [] };
    const options = authOptions(envOf(extra));
    const auth = createAuth({ ...options, ...override, baseURL: "http://localhost:3000", database: memoryAdapter(database) } as never);

    return { auth, database };
};

type Auth = ReturnType<typeof instance>["auth"];

const post = async (auth: Auth, path: string, body: Record<string, string>, ip?: string) =>
    auth.handler(
        new Request(`http://localhost:3000/api/auth${path}`, {
            body: JSON.stringify(body),
            headers: { "content-type": "application/json", origin: "http://localhost:3000", ...(ip === undefined ? {} : { "cf-connecting-ip": ip }) },
            method: "POST",
        }),
    );

const signUp = async (auth: Auth, n: number, ip?: string) => post(auth, "/sign-up/email", { email: `person${String(n)}@example.com`, name: "person", password: PASSWORD }, ip);
const signIn = async (auth: Auth, n: number, ip?: string) => post(auth, "/sign-in/email", { email: `person${String(n)}@example.com`, password: PASSWORD }, ip);
const reset = async (auth: Auth, n: number, ip?: string) => post(auth, "/request-password-reset", { email: `person${String(n)}@example.com` }, ip);

const statuses = async (count: number, call: (n: number) => Promise<Response>) => {
    const out: number[] = [];

    for (let n = 0; n < count; n += 1) {
        // eslint-disable-next-line no-await-in-loop -- the requests must reach the counter one after the other
        out.push((await call(n)).status);
    }

    return out;
};

describe("the rules in the options", () => {
    it("limits exactly the three routes behind the bot check, and leaves the two of the MCP sign-in to the limit in front of the app", async () => {
        expect(AUTH_RATE_LIMITS).toStrictEqual({
            "/request-password-reset": { max: 5, window: 600 },
            "/sign-in/email": { max: 10, window: 60 },
            "/sign-up/email": { max: 10, window: 600 },
        });

        const { customRules } = authOptions(envOf()).rateLimit ?? {};

        expect(Object.keys(customRules ?? {}).toSorted()).toStrictEqual([...Object.keys(AUTH_RATE_LIMITS), "/oauth2/register", "/oauth2/token"].toSorted());

        // A route without a limit here must be counted in front, with every binding a deployment has.
        for (const path of ["/oauth2/register", "/oauth2/token"]) {
            const request = new Request(`https://app.example/api/auth${path}`, { headers: { "cf-connecting-ip": "203.0.113.5" }, method: "POST" });
            const limit = vi.fn(async () => ({ success: false }));

            expect(await authRateLimitRules(envOf())[path]?.(request)).toBe(false);
            expect((await limitByAddress(request, { BETTER_AUTH_URL: "https://app.example", MCP_HOSTED_RATE_LIMITER: { limit }, MCP_REGISTER_RATE_LIMITER: { limit } }))?.status).toBe(429);
        }
    });

    it("takes the address from the header only Cloudflare sets", () => {
        expect(authOptions(envOf()).advanced?.ipAddress?.ipAddressHeaders).toStrictEqual(["cf-connecting-ip"]);
    });

    it("leaves the routes of the platform out: no rule for /api/auth/ui-config, the organisation routes, or anything outside /api/auth", () => {
        const keys = Object.keys(authOptions(envOf()).rateLimit?.customRules ?? {});

        for (const path of ["/organization/create", "/organization/accept-invitation", "/ui-config", "/get-session", "/_lunora/health", "/_lunora/scheduler/dispatch"]) {
            expect(keys).not.toContain(path);
        }
    });

    // The hundredfold allowance for a request without an address is not tested: under vitest better-auth answers 127.0.0.1 for a request without the header (NODE_ENV=test).
    it("gives the rule on a normal request and no limit on a development stack", async () => {
        const rules = authRateLimitRules(envOf());
        const withIp = new Request("http://localhost:3000/api/auth/sign-up/email", { headers: { "cf-connecting-ip": "203.0.113.5" } });

        expect(await rules["/sign-up/email"]?.(withIp)).toStrictEqual({ max: 10, window: 600 });

        const development = authRateLimitRules(envOf({ WORKER_ENV: "development" }));

        for (const path of Object.keys(AUTH_RATE_LIMITS)) {
            expect(await development[path]?.(withIp)).toBe(false);
        }
    });
});

// Every sign-up and sign-in hashes a password, ten and more of them in one test: a busy machine gets the time.
describe("a real auth instance", { timeout: 30_000 }, () => {
    it("refuses the 11th sign-up from one address with a 429 and lets another address through", async () => {
        const { auth, database } = instance();
        const first = await statuses(11, async (n) => signUp(auth, n, "203.0.113.5"));

        expect(first.slice(0, 10)).toStrictEqual(Array.from({ length: 10 }, () => 200));
        expect(first[10]).toBe(429);
        expect(await signUp(auth, 99, "203.0.113.6")).toHaveProperty("status", 200);
        expect(database["user"]).toHaveLength(11);
    });

    it("keeps the counters apart per route: sign-ups used up do not block a sign-in or a reset from the same address", async () => {
        const { auth } = instance();

        await statuses(11, async (n) => signUp(auth, n, "203.0.113.5"));

        expect((await signIn(auth, 0, "203.0.113.5")).status).not.toBe(429);
        expect((await reset(auth, 0, "203.0.113.5")).status).not.toBe(429);
    });

    it("refuses the 6th password reset and the 11th sign-in from one address", async () => {
        const { auth } = instance();

        expect((await statuses(6, async (n) => reset(auth, n, "203.0.113.7"))).map((status) => status === 429)).toStrictEqual([false, false, false, false, false, true]);
        expect((await statuses(11, async (n) => signIn(auth, n, "203.0.113.8"))).map((status) => status === 429)).toStrictEqual([...Array.from({ length: 10 }, () => false), true]);
    });

    it("does not limit a development stack", async () => {
        const { auth } = instance({ WORKER_ENV: "development" });

        expect(await statuses(11, async (n) => signUp(auth, n, "203.0.113.5"))).not.toContain(429);
    });

    it("does not count the paths it has no rule for against the three", async () => {
        const { auth, database } = instance();

        for (let n = 0; n < 20; n += 1) {
            // eslint-disable-next-line no-await-in-loop -- one after the other
            expect((await auth.handler(new Request("http://localhost:3000/api/auth/get-session", { headers: { "cf-connecting-ip": "203.0.113.5" } }))).status).not.toBe(429);
        }

        expect(database["rateLimit"].every((row) => !String(row["key"]).includes("/sign-"))).toBe(true);
    });

    // better-auth's database store prunes counters older than the longest window it knows of, and it only reads the windows of object rules and plugin rules: our rules are
    // functions, so without the plugin of `rateLimitWindowsPlugin` the cutoff is 60 s and a counter rolling over on another path wipes the 600 s sign-up counters.
    it("keeps the 600 s counters when a counter on another path rolls over after 61 s: the 11th sign-up is still a 429", async () => {
        vi.useFakeTimers();

        try {
            vi.setSystemTime(new Date("2026-12-20T10:00:00Z"));

            const { auth } = instance();
            const getSession = async () => auth.handler(new Request("http://localhost:3000/api/auth/get-session", { headers: { "cf-connecting-ip": "203.0.113.5" } }));

            expect((await statuses(10, async (n) => signUp(auth, n, "203.0.113.5"))).every((status) => status === 200)).toBe(true);
            await getSession();
            vi.setSystemTime(new Date("2026-12-20T10:01:01Z"));
            // The counter of this path is older than its window: it rolls over, and that is when better-auth prunes.
            await getSession();

            expect((await signUp(auth, 10, "203.0.113.5")).status).toBe(429);
        } finally {
            vi.useRealTimers();
        }
    });

    it("fails closed when the counter store throws: the request is not handled, and no account is made", async () => {
        const { auth, database } = instance({}, { rateLimit: { ...authOptions(envOf()).rateLimit, customStorage: { consume: async () => Promise.reject(new Error("store down")) } } });

        await expect(signUp(auth, 0, "203.0.113.5")).rejects.toThrow("store down");
        expect(database["user"]).toHaveLength(0);
    });
});

describe("what the visitor reads when the limit is hit", () => {
    const shown = (locale: string): string =>
        mapAuthError(new AuthActionError({ message: "Too many requests. Please try again later.", status: 429 }), authLocalization(locale) as Parameters<typeof mapAuthError>[1], "");

    it("is a sentence that is true for every window, in German and in English", () => {
        expect(shown("de")).toBe("Zu viele Versuche. Bitte warte einige Minuten und versuche es erneut.");
        expect(shown("en")).toBe("Too many attempts. Please wait a few minutes and try again.");
    });
});
