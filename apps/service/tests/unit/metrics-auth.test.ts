import { admin } from "@lunora/auth/plugins";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * The sign-up and the organisation are counted from better-auth's hooks (`lunora/auth/index.ts`, plan 045 step 2). These are the service's own hooks,
 * taken from `authOptions(env)`: the person hook runs inside a real better-auth instance over an in-memory database (`auth.api.signUpEmail`, the admin
 * plugin's `createUser`), and the organisation hook is called as better-auth calls it, with the root shard replaced by a stand-in that records what
 * it was asked and can fail or stay silent. What is NOT covered: the D1 adapter and the route of a sign-up over HTTP (`/api/auth/sign-up/email` with
 * the captcha and the verification mail), and that better-auth calls `afterCreateOrganization` after its own writes (better-auth's own behaviour).
 */

const shard = {
    calls: [] as { args: Record<string, unknown>; ref: string }[],
    /** How a call of one function answers: it throws, or never answers. Others answer `null`. */
    failing: new Set<string>(),
    hanging: new Set<string>(),
};

/** The consent the auth tables hold; `null` for none. */
let consent: Record<string, unknown> | null = null;

vi.mock("lunorash/runtime", () => ({
    createShardClient: () => ({
        call: async (ref: { __lunoraRef: string }, args: Record<string, unknown>) => {
            shard.calls.push({ args, ref: ref.__lunoraRef });

            if (shard.failing.has(ref.__lunoraRef)) {
                throw new Error("the root shard is down");
            }

            if (shard.hanging.has(ref.__lunoraRef)) {
                return new Promise(() => undefined);
            }

            return ref.__lunoraRef === "referrals:referrerOf" ? null : null;
        },
    }),
}));

// `getAuth(env).$context` is used by the undo of a refused creation and the referral lookup; the instance is a stand-in, as in `client-removal.test.ts`.
vi.mock("@lunora/auth", async (original) => ({
    ...(await original<typeof import("@lunora/auth")>()),
    createAuth: () => ({ $context: Promise.resolve({ adapter: { count: async () => 0, delete: async () => undefined, deleteMany: async () => 0, findMany: async () => [], findOne: async ({ model }: { model: string }) => (model === "oauthConsent" ? consent : null), update: async () => null } }) }),
    lunoraD1Adapter: () => ({}),
}));

const { authOptions } = await import("../../lunora/auth/index");

const SECRET = "a-secret-long-enough-for-the-test-instance-1234"; // secret-scanner:allow -- a made-up secret for the test auth instance, no credential.
const PASSWORD = "Test-Passw0rd-1!"; // secret-scanner:allow -- a made-up password for the test sign-up, no credential.
const env = { BETTER_AUTH_SECRET: SECRET, DB: {}, SHARD: {} } as unknown as Parameters<typeof authOptions>[0];
const options = authOptions(env) as unknown as {
    databaseHooks: unknown;
    hooks: Record<"after" | "before", (ctx: unknown) => Promise<unknown>>;
    plugins: { id: string; options?: { organizationHooks?: Record<string, (data: unknown) => Promise<void>> } }[];
    user: { additionalFields: Record<string, unknown> };
};
const organizationHooks = options.plugins.find((plugin) => plugin.id === "organization")?.options?.organizationHooks ?? {};

const increments = () => shard.calls.filter((call) => call.ref === "metrics:increment").map((call) => call.args["metric"]);

/** better-auth over an in-memory database with the service's own person hooks and extra fields; no verification mail, so a sign-up needs no mailer. */
const instance = () => {
    const database: Record<string, Record<string, unknown>[]> = { account: [], session: [], user: [], verification: [] };
    const auth = betterAuth({
        baseURL: "http://localhost:3000",
        database: memoryAdapter(database),
        databaseHooks: options.databaseHooks as never,
        emailAndPassword: { enabled: true },
        plugins: [admin()],
        secret: SECRET,
        user: { additionalFields: options.user.additionalFields as never },
    });

    return { auth, database };
};

const signUp = (auth: ReturnType<typeof instance>["auth"], email: string) => auth.api.signUpEmail({ asResponse: false, body: { email, name: "person", password: PASSWORD }, returnHeaders: true });

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
    shard.calls.length = 0;
    shard.failing.clear();
    shard.hanging.clear();
    consent = null;
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("a sign-up is counted by the person hook", () => {
    it("counts an email sign-up exactly once, with the metric and the time, and nothing that names the person", async () => {
        const { auth, database } = instance();

        await signUp(auth, "one@example.invalid");

        expect(database.user).toHaveLength(1);
        expect(increments()).toEqual(["sign_up_completed"]);
        expect(JSON.stringify(shard.calls)).not.toMatch(/example\.invalid|person/);
        expect(Object.keys(shard.calls[0]!.args).sort()).toEqual(["at", "metric"]);
    });

    it("counts a second person once more, and a sign-up that is sent again for the same address not at all", async () => {
        const { auth } = instance();

        await signUp(auth, "one@example.invalid");
        await signUp(auth, "two@example.invalid");
        await expect(signUp(auth, "one@example.invalid")).rejects.toThrow("User already exists");

        expect(increments()).toEqual(["sign_up_completed", "sign_up_completed"]);
    });

    it("counts no account that an administrator creates for someone else", async () => {
        const { auth, database } = instance();
        const { headers } = await signUp(auth, "boss@example.invalid");

        shard.calls.length = 0;
        database.user[0]!["role"] = "admin";

        const cookie = headers
            .getSetCookie()
            .map((line) => line.split(";")[0])
            .join("; ");
        const created = await auth.api.createUser({ body: { email: "made@example.invalid", name: "made", password: PASSWORD, role: "user" }, headers: new Headers({ cookie }) });

        expect(created.user.email).toBe("made@example.invalid");
        expect(database.user).toHaveLength(2);
        expect(increments()).toEqual([]);
    });

    it("does not fail the sign-up when the root shard throws, and logs the code", async () => {
        shard.failing.add("metrics:increment");

        const { auth, database } = instance();

        await expect(signUp(auth, "one@example.invalid")).resolves.toBeDefined();
        expect(database.user).toHaveLength(1);
        expect(increments()).toEqual(["sign_up_completed"]);
        expect(warn).toHaveBeenCalledTimes(1);
        expect(JSON.parse(String(warn.mock.calls[0]![0]))).toEqual({ code: "Error", event: "metrics.count_failed", metric: "sign_up_completed" });
    });

    it("does not make the person wait for a root shard that never answers: the sign-up goes through once the wait is over", async () => {
        shard.hanging.add("metrics:increment");

        const { auth, database } = instance();
        const started = Date.now();

        await expect(signUp(auth, "one@example.invalid")).resolves.toBeDefined();

        expect(database.user).toHaveLength(1);
        expect(Date.now() - started).toBeLessThan(4000);
        expect(JSON.parse(String(warn.mock.calls[0]![0]))).toEqual({ code: "TIMEOUT", event: "metrics.count_failed", metric: "sign_up_completed" });
    });
});

describe("letting an assistant in and ending its access are counted by the route hooks", () => {
    /** A call as better-auth hands it to a hook, with Ada signed in. */
    const callOf = (path: string, body: unknown, returned?: unknown) => ({
        body,
        context: { returned, session: { session: { id: "s1" }, user: { id: "ada" } } },
        headers: new Headers(),
        path,
        request: new Request(`http://localhost:3000/api/auth${path}`, { method: "POST" }),
    });

    it("counts an approval, and neither a refusal nor a call that failed", async () => {
        await options.hooks.after(callOf("/oauth2/consent", { accept: false }));
        await options.hooks.after(callOf("/oauth2/consent", { accept: true }, new Error("no such request")));
        expect(increments()).toEqual([]);

        await options.hooks.after(callOf("/oauth2/consent", { accept: true }));
        expect(increments()).toEqual(["assistant_approved"]);
    });

    it("counts the end of a person's own access once, and nothing for someone else's or a missing one", async () => {
        await options.hooks.before(callOf("/oauth2/delete-consent", { id: "g1" }));
        consent = { clientId: "c1", referenceId: "org_1", userId: "bob" };
        await options.hooks.before(callOf("/oauth2/delete-consent", { id: "g1" }));
        expect(increments()).toEqual([]);

        consent = { clientId: "c1", referenceId: "org_1", userId: "ada" };
        await options.hooks.before(callOf("/oauth2/delete-consent", { id: "g1" }));
        expect(increments()).toEqual(["assistant_disconnected"]);
    });
});

describe("an organisation is counted by the creation hook", () => {
    const created = { organization: { id: "org_1", metadata: { businessConfirmed: true, companyName: "Muster GmbH" }, name: "Agentur", slug: "agentur" }, user: { id: "u1" } };
    const afterCreate = organizationHooks["afterCreateOrganization"]!;

    it("counts a creation once, after the acceptance, the projection, the trial and the referral: the person waits for none of the work on the count", async () => {
        await afterCreate(created);

        expect(shard.calls.map((call) => call.ref)).toEqual(["terms_acceptance:record", "saas:syncOrganization", "trials:start", "metrics:increment"]);
        expect(increments()).toEqual(["organization_created"]);
    });

    it("counts nothing when the acceptance cannot be written: the creation is refused and undone", async () => {
        shard.failing.add("terms_acceptance:record");

        await expect(afterCreate(created)).rejects.toMatchObject({ status: "INTERNAL_SERVER_ERROR" });

        expect(increments()).toEqual([]);
        expect(shard.calls.map((call) => call.ref)).toEqual(["terms_acceptance:record"]);
    });

    it("counts nothing for a creation without the business confirmation", async () => {
        await expect(afterCreate({ ...created, organization: { ...created.organization, metadata: {} } })).rejects.toThrow("§ 14 BGB");

        expect(increments()).toEqual([]);
    });

    it("does not fail the creation when the root shard throws or never answers", async () => {
        shard.failing.add("metrics:increment");
        await expect(afterCreate(created)).resolves.toBeUndefined();
        expect(increments()).toEqual(["organization_created"]);

        shard.failing.clear();
        shard.hanging.add("metrics:increment");
        shard.calls.length = 0;

        const started = Date.now();

        await expect(afterCreate(created)).resolves.toBeUndefined();
        expect(Date.now() - started).toBeLessThan(4000);
        // The trial had been started before the count was handed on.
        expect(shard.calls.map((call) => call.ref)).toEqual(["terms_acceptance:record", "saas:syncOrganization", "trials:start", "metrics:increment"]);
    });
});
