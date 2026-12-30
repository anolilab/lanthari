import { readFileSync } from "node:fs";

import { admin } from "@lunora/auth/plugins";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { afterEach, describe, expect, it, vi } from "vitest";

/*
 * The bot check on sign-up, sign-in and password reset (`AUTH_CAPTCHA`, `CAPTCHA_ENDPOINTS` in `lunora/auth/index.ts`). The plugin is taken from `authOptions(env)`
 * and runs inside a real better-auth instance over an in-memory database; Cloudflare's verification endpoint is replaced by a stand-in. What is NOT covered: the
 * widget in a browser (the script from `challenges.cloudflare.com`), and the real verification call.
 */

vi.mock("lunorash/runtime", () => ({ createShardClient: () => ({ call: async () => null }) }));

vi.mock("@lunora/auth", async (original) => ({
    ...(await original<typeof import("@lunora/auth")>()),
    createAuth: () => ({ $context: Promise.resolve({ adapter: {} }) }),
    lunoraD1Adapter: () => ({}),
}));

const { authOptions, CAPTCHA_ENDPOINTS } = await import("../../lunora/auth/index");
const { CAPTCHA_ENDPOINTS: KIT_ENDPOINTS } = await import("../../lunora/auth-ui/core/captcha");
const { CAPTCHA_ACTION } = await import("../../lunora/auth-ui/core/captcha-endpoints");

const SECRET = "a-secret-long-enough-for-the-test-instance-1234"; // secret-scanner:allow -- a made-up secret for the test auth instance, no credential.
const PASSWORD = "Test-Passw0rd-1!"; // secret-scanner:allow -- a made-up password for the test sign-up, no credential.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

type Plugin = { id: string; options?: { allowedHostnames?: string[]; endpoints?: string[]; expectedAction?: string } };

const pluginsOf = (extra: Record<string, string>) => {
    const env = { BETTER_AUTH_SECRET: SECRET, DB: {}, SHARD: {}, ...extra } as unknown as Parameters<typeof authOptions>[0];

    return (authOptions(env) as unknown as { plugins: Plugin[] }).plugins;
};

const production = { AUTH_CAPTCHA: "1", BETTER_AUTH_URL: "https://lanthari.test", TURNSTILE_SECRET: "turnstile-test-secret" }; // secret-scanner:allow -- a made-up value, no credential.

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("which routes are behind the bot check", () => {
    it("guards exactly the three routes the sign-in kit sends its token to", () => {
        // One constant: the server passes it to the plugin and the kit attaches the token to exactly these routes.
        expect(KIT_ENDPOINTS).toBe(CAPTCHA_ENDPOINTS);
        expect(CAPTCHA_ENDPOINTS).toStrictEqual(["/sign-up/email", "/sign-in/email", "/request-password-reset"]);
        // The organisation page has no widget: a guarded route there would refuse every call.
        expect(CAPTCHA_ENDPOINTS).not.toContain("/organization/create");
    });

    it("adds the plugin only with the flag and the secret", () => {
        expect(pluginsOf(production).find((plugin) => plugin.id === "captcha")?.options?.endpoints).toStrictEqual(CAPTCHA_ENDPOINTS);
        expect(pluginsOf(production).find((plugin) => plugin.id === "captcha")?.options?.expectedAction).toBe(CAPTCHA_ACTION);
        expect(pluginsOf({ AUTH_CAPTCHA: "1" }).some((plugin) => plugin.id === "captcha")).toBe(false);

        for (const AUTH_CAPTCHA of ["", "0"]) {
            expect(pluginsOf({ ...production, AUTH_CAPTCHA }).some((plugin) => plugin.id === "captcha")).toBe(false);
        }
    });

    it("is switched on in production and never added on a development stack", () => {
        expect(read("../../wrangler.jsonc")).toMatch(/"vars": \{[^}]*"AUTH_CAPTCHA": "1"/u);
        // A `.dev.vars` written before the flag existed still gets the committed `"1"`: the stack's own marker decides.
        expect(pluginsOf({ ...production, WORKER_ENV: "development" }).some((plugin) => plugin.id === "captcha")).toBe(false);
    });
});

describe("a sign-up behind the bot check", () => {
    const instance = (extra: Record<string, string> = {}) => {
        const database: Record<string, Record<string, unknown>[]> = { account: [], session: [], user: [], verification: [] };
        const captcha = pluginsOf({ ...production, ...extra }).find((plugin) => plugin.id === "captcha");

        return {
            auth: betterAuth({
                baseURL: "http://localhost:3000",
                database: memoryAdapter(database),
                emailAndPassword: { enabled: true },
                plugins: [captcha as never, admin()],
                secret: SECRET,
            }),
            database,
        };
    };

    const signUp = (auth: ReturnType<typeof instance>["auth"], headers: Record<string, string>) =>
        auth.handler(
            new Request("http://localhost:3000/api/auth/sign-up/email", {
                body: JSON.stringify({ email: "person@example.com", name: "person", password: PASSWORD }),
                headers: { "content-type": "application/json", origin: "http://localhost:3000", ...headers },
                method: "POST",
            }),
        );

    const verifyAs = (success: boolean, hostname: string | undefined = "lanthari.test", action: string | undefined = CAPTCHA_ACTION) => {
        const verify = vi.fn(async () => Response.json({ action, hostname, success }));

        vi.stubGlobal("fetch", verify);

        return verify;
    };

    it("refuses a request without a token and creates no account", async () => {
        const verify = verifyAs(true);
        const { auth, database } = instance();

        expect((await signUp(auth, {})).status).toBe(400);
        expect(database["user"]).toHaveLength(0);
        expect(verify).not.toHaveBeenCalled();
    });

    it("refuses a token Cloudflare does not accept", async () => {
        const verify = verifyAs(false);
        const { auth, database } = instance();

        expect((await signUp(auth, { "x-captcha-response": "not-a-person" })).status).toBe(403);
        expect(database["user"]).toHaveLength(0);
        expect(verify).toHaveBeenCalledTimes(1);
    });

    it("accepts a token Cloudflare accepts", async () => {
        verifyAs(true);
        const { auth, database } = instance();

        expect((await signUp(auth, { "x-captcha-response": "a-person" })).status).toBe(200);
        expect(database["user"]).toHaveLength(1);
    });

    it("refuses a token minted for another action", async () => {
        verifyAs(true, "lanthari.test", "other_action");
        const { auth, database } = instance();

        expect((await signUp(auth, { "x-captcha-response": "a-person" })).status).toBe(403);
        expect(database["user"]).toHaveLength(0);
    });

    it("refuses a token whose widget ran on another address, and every token while the app does not know its own", async () => {
        for (const [hostname, extra] of [["elsewhere.test", {}], ["", {}], ["lanthari.test", { BETTER_AUTH_URL: "" }], ["", { BETTER_AUTH_URL: "" }]] as const) {
            verifyAs(true, hostname);
            const { auth, database } = instance(extra);

            // eslint-disable-next-line no-await-in-loop -- each case replaces the stand-in for `fetch`
            expect((await signUp(auth, { "x-captcha-response": "a-person" })).status).toBe(403);
            expect(database["user"]).toHaveLength(0);
        }
    });
});

describe("the widget's side of the action", () => {
    it("asks Turnstile for the same action the server expects", () => {
        expect(read("../../src/routes/auth.$view.tsx")).toContain("action={CAPTCHA_ACTION}");
        expect(read("../../lunora/auth-ui/core/captcha.ts")).toContain("options.action");
        expect(read("../../lunora/auth-ui/react/extras.tsx")).toContain("action,");
    });
});

describe("what the privacy notice says about the check", () => {
    const privacy = read("../../src/routes/privacy.tsx");

    it("names the pages where it runs, not a list of steps, and no longer says registration and sign-in are left out", () => {
        expect(privacy).not.toContain("nicht bei Registrierung und Anmeldung");
        expect(privacy).toContain("Bei der kostenlosen Prüfung und auf den Seiten für Registrierung, Anmeldung, Passwort und Einladungen prüft Cloudflare Turnstile");
        expect(privacy).toContain("bei der kostenlosen Prüfung und auf den Seiten für Registrierung, Anmeldung, Passwort und Einladungen außerdem Cookies");
        expect(privacy).not.toContain("beim Zurücksetzen des Passworts prüft Cloudflare Turnstile");
        expect(privacy).toContain("sind diese Schritte nicht möglich");
    });
});
