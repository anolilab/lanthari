import { describe, expect, it, vi } from "vitest";

import * as limits from "../../lunora/auth/limits";

/*
 * The rate-limit rules live in `lunora/auth/limits.ts` and `lunora/auth/index.ts` re-exports them and configures better-auth with them. This holds the two to be one thing:
 * the names `index.ts` exports are the module's own, and `authOptions` is built from exactly them (the behaviour of the rules is `auth-rate-limit.test.ts`).
 */

vi.mock("lunorash/runtime", () => ({ createShardClient: () => ({ call: async () => null }) }));
vi.mock("@lunora/mail", () => ({ createMailerFromEnv: () => ({ send: async () => undefined }) }));

const index = await import("../../lunora/auth/index");

const SECRET = "a-secret-long-enough-for-the-test-instance-1234"; // secret-scanner:allow -- a made-up secret for the test auth instance, no credential.

type Env = Parameters<typeof index.authOptions>[0];

const envOf = (extra: Record<string, string> = {}) => ({ BETTER_AUTH_SECRET: SECRET, DB: {}, MAIL_FROM: "service@example.com", SHARD: {}, ...extra }) as unknown as Env;

const withIp = new Request("http://localhost:3000/api/auth/sign-up/email", { headers: { "cf-connecting-ip": "203.0.113.5" } });

describe("the rate-limit module and the auth options", () => {
    it("is re-exported by index.ts as the same values", () => {
        expect(index.AUTH_RATE_LIMITS).toBe(limits.AUTH_RATE_LIMITS);
        expect(index.authRateLimitRules).toBe(limits.authRateLimitRules);
        expect(index.rateLimitWindowsPlugin).toBe(limits.rateLimitWindowsPlugin);
    });

    it("configures the options with its address header", () => {
        expect(limits.CLIENT_IP_HEADERS).toStrictEqual(["cf-connecting-ip"]);
        expect(index.authOptions(envOf()).advanced?.ipAddress?.ipAddressHeaders).toBe(limits.CLIENT_IP_HEADERS);
    });

    it("configures the options with rules for the module's paths, giving what the module's rules give", async () => {
        const configured = index.authOptions(envOf()).rateLimit?.customRules ?? {};
        const own = limits.authRateLimitRules(envOf());

        // The two routes that are counted in front of the app instead (`lib/address-limit.ts`) are named too, to turn the library's own limit off.
        const paths = [...Object.keys(limits.AUTH_RATE_LIMITS), "/oauth2/register", "/oauth2/token"].toSorted();

        expect(Object.keys(configured).toSorted()).toStrictEqual(paths);
        expect(Object.keys(own).toSorted()).toStrictEqual(paths);

        for (const [path, rule] of Object.entries(limits.AUTH_RATE_LIMITS)) {
            // eslint-disable-next-line no-await-in-loop -- one rule after the other
            expect(await configured[path]?.(withIp), path).toStrictEqual({ ...rule });
            // eslint-disable-next-line no-await-in-loop -- one rule after the other
            expect(await own[path]?.(withIp), path).toStrictEqual({ ...rule });
        }
    });

    it("leaves a development stack unlimited, in the options and in the module's rules", async () => {
        const development = envOf({ WORKER_ENV: "development" });
        const configured = index.authOptions(development).rateLimit?.customRules ?? {};
        const own = limits.authRateLimitRules(development);

        for (const path of Object.keys(limits.AUTH_RATE_LIMITS)) {
            // eslint-disable-next-line no-await-in-loop -- one rule after the other
            expect(await configured[path]?.(withIp), path).toBe(false);
            // eslint-disable-next-line no-await-in-loop -- one rule after the other
            expect(await own[path]?.(withIp), path).toBe(false);
        }
    });

    it("keeps the pruning plugin of the module in the options' plugin list, and its window is the longest of the rules", () => {
        const plugins = (index.authOptions(envOf()).plugins ?? []) as unknown[];

        expect(plugins).toContain(limits.rateLimitWindowsPlugin);
        expect(limits.rateLimitWindowsPlugin.rateLimit[0]?.window).toBe(Math.max(...Object.values(limits.AUTH_RATE_LIMITS).map((rule) => rule.window)));
        expect(limits.rateLimitWindowsPlugin.rateLimit[0]?.pathMatcher("/sign-up/email")).toBe(false);
    });
});
