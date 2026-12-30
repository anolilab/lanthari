import type { BetterAuthOptions } from "better-auth";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Deleting one's account, through better-auth's real routes with the service's own options over an in-memory database: the request, the mailed link, and what
 * becomes of the organisations the person owns alone. The shards are a stand-in that records what it was asked and can fail. What is not covered: the D1
 * adapter, the erasure the root shard schedules for a deleted organisation (`account-live.test.ts`), and the payment provider.
 */

type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({ calls: [] as { args: Record<string, unknown>; ref: string }[], database: {} as Record<string, Record<string, unknown>[]>, failing: new Set<string>() }));

vi.mock("lunorash/runtime", () => ({
    createShardClient: () => ({
        call: async (reference: { __lunoraRef: string }, args: Record<string, unknown>) => {
            state.calls.push({ args, ref: reference.__lunoraRef });

            if (state.failing.has(`${reference.__lunoraRef}:${String(args["organizationId"])}`)) {
                throw new Error("the shard is down");
            }

            return null;
        },
    }),
}));

const TABLES = ["account", "apikey", "invitation", "jwks", "member", "oauthAccessToken", "oauthClient", "oauthConsent", "oauthRefreshToken", "organization", "rateLimit", "session", "user", "verification"];

const build = (options: BetterAuthOptions) => betterAuth({ ...options, database: memoryAdapter(state.database) });

vi.mock("@lunora/auth", async (original) => ({ ...(await original<typeof import("@lunora/auth")>()), createAuth: (options: BetterAuthOptions) => build(options), lunoraD1Adapter: () => undefined }));

const BASE = "http://localhost:3000";
const PASSWORD = "Test-Passw0rd-1!"; // secret-scanner:allow -- a made-up password for the test sign-up, no credential.
const env = { BETTER_AUTH_SECRET: "a-secret-long-enough-for-the-test-instance-1234", BETTER_AUTH_URL: BASE, DB: {}, SHARD: {}, WORKER_ENV: "development" }; // secret-scanner:allow -- made up.

let mails: string[] = [];
let auth: Awaited<ReturnType<typeof load>>;

const load = async () => {
    vi.resetModules();

    const { getAuth } = await import("../../lunora/auth/index");

    return getAuth(env as never) as unknown as ReturnType<typeof build>;
};

const table = (name: string): Row[] => state.database[name]!;
const call = (path: string, init: { body?: unknown; cookie?: string } = {}) =>
    auth.handler(
        new Request(path.startsWith("http") ? path : `${BASE}/api/auth${path}`, {
            ...(init.body === undefined ? {} : { body: JSON.stringify(init.body), method: "POST" }),
            headers: { "content-type": "application/json", cookie: init.cookie ?? "", origin: BASE },
        }),
    );

const person = async (name: string, fields: Row = {}): Promise<string> => {
    const email = `${name}@example.invalid`;

    expect((await call("/sign-up/email", { body: { email, name, password: PASSWORD } })).status).toBe(200);

    const row = table("user").find((user) => user["email"] === email)!;

    Object.assign(row, { emailVerified: true }, fields);

    return row["id"] as string;
};

/** An organisation with its members, in the order given: each one joined a day after the one before. */
const organization = (id: string, members: [userId: string, role: string][]): void => {
    table("organization").push({ createdAt: new Date(), id, name: `Firma ${id}`, slug: id });

    for (const [index, [userId, role]] of members.entries()) {
        table("member").push({ createdAt: new Date(Date.UTC(2026, 0, 1 + index)), id: `${id}-${userId}`, organizationId: id, role, userId });
    }
};

const rolesIn = (id: string) => Object.fromEntries(table("member").filter((row) => row["organizationId"] === id).map((row) => [row["userId"], row["role"]]));
const organizations = () => table("organization").map((row) => row["id"]);
const cancels = () => state.calls.filter((entry) => entry.ref === "payment:cancelAllForOrganization").map((entry) => entry.args);
const askedFor = (id: string) => state.calls.filter((entry) => entry.args["organizationId"] === id).map((entry) => entry.ref);

const signIn = async (name: string): Promise<string> =>
    (await call("/sign-in/email", { body: { email: `${name}@example.invalid`, password: PASSWORD } })).headers
        .getSetCookie()
        .map((line) => line.split(";")[0])
        .join("; ");

const DONE = "/auth/account-deletion?result=done";
const FAILED = "/auth/account-deletion?result=failed";

/** Signs in, asks for the deletion, and opens the mailed link; `between` runs after the mail was sent. `ended` is the page the link led to. */
const deleteAccount = async (name: string, between: () => void = () => undefined): Promise<{ ended: string | null; link: string; mail: string }> => {
    const cookie = await signIn(name);

    mails = [];
    state.calls.length = 0;
    expect((await call("/delete-user", { body: { callbackURL: DONE }, cookie })).status).toBe(200);

    const mail = mails.join("\n");
    const link = /https?:\S+delete-user\S+/u.exec(mail)![0];

    between();
    mails = [];

    return { ended: (await call(link, { cookie })).headers.get("location"), link, mail };
};

beforeEach(async () => {
    for (const name of TABLES) {
        state.database[name] = [];
    }

    state.calls.length = 0;
    state.failing.clear();
    mails = [];
    vi.spyOn(console, "log").mockImplementation((line: unknown) => {
        mails.push(String(line));
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    auth = await load();
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("deleting an account that owns an organisation alone", () => {
    it("deletes an organisation nobody else is in, ends its subscription at once, and has its data erased", async () => {
        const anna = await person("anna");

        organization("solo", [[anna, "owner"]]);

        const { ended, mail } = await deleteAccount("anna");

        expect(mail).toContain("Firma solo");
        expect(mail).toContain("/settings/data#export");
        expect(ended).toBe(DONE);
        expect(table("user")).toEqual([]);
        expect(organizations()).toEqual([]);
        expect(rolesIn("solo")).toEqual({});
        expect(cancels()).toEqual([{ organizationId: "solo" }]);
        expect(state.calls.find((entry) => entry.ref === "saas:syncOrganization")?.args).toMatchObject({ organizationId: "solo", status: "deleted" });
        // Nothing is written to its shard afterwards: that would put rows back into what is being erased.
        expect(askedFor("solo")).toEqual(["payment:cancelAllForOrganization", "saas:syncOrganization"]);
        expect(mails).toEqual([]);
    });

    it("hands it to the admin who has been there longest, ends a paid plan with its period, and tells the new owner", async () => {
        const [anna, member, late, admin] = [await person("anna"), await person("member"), await person("late"), await person("admin", { locale: "en" })];

        organization("team", [[anna, "owner"], [member, "member"], [admin, "admin"], [late, "admin"]]);

        const { ended, mail } = await deleteAccount("anna");

        expect(mail).toContain("Firma team geht an admin über");
        expect(ended).toBe(DONE);
        expect(rolesIn("team")).toEqual({ [admin]: "owner", [late]: "admin", [member]: "member" });
        expect(organizations()).toEqual(["team"]);
        expect(cancels()).toEqual([{ atPeriodEnd: true, organizationId: "team" }]);
        expect(askedFor("team")).toContain("payment:forgetCustomer");
        expect(askedFor("team")).toContain("referrals:dropPayoutDetails");
        expect(askedFor("team")).toContain("team:recordAccountDeleted");
        expect(mails).toHaveLength(1);
        expect(mails[0]).toContain("admin@example.invalid: You now own Firma team");
    });

    it("hands it to a member when there is no admin who could run it: a suspended one is passed over", async () => {
        const [anna, admin, member] = [await person("anna"), await person("admin", { banned: true }), await person("member")];

        organization("team", [[anna, "owner"], [admin, "admin"], [member, "member"]]);

        expect((await deleteAccount("anna")).ended).toBe(DONE);
        expect(rolesIn("team")).toEqual({ [admin]: "admin", [member]: "owner" });
    });

    it("deletes it when only viewers and clients are left", async () => {
        const [anna, viewer, client] = [await person("anna"), await person("viewer"), await person("client")];

        organization("rest", [[anna, "owner"], [viewer, "viewer"], [client, "client"]]);

        expect((await deleteAccount("anna")).ended).toBe(DONE);
        expect(organizations()).toEqual([]);
        expect(table("user").map((user) => user["id"])).toEqual([viewer, client]);
    });

    it("finds the staff of an organisation with more clients than one read returns", async () => {
        const [anna, admin] = [await person("anna"), await person("admin")];

        organization("big", [[anna, "owner"], ...Array.from({ length: 150 }, (_, index): [string, string] => [`c${String(index)}`, "client"]), [admin, "admin"]]);

        expect((await deleteAccount("anna")).ended).toBe(DONE);
        expect(rolesIn("big")[admin]).toBe("owner");
    });

    it("leaves an organisation with another owner, and one the person is only a member of, as they are", async () => {
        const [anna, bob] = [await person("anna"), await person("bob")];

        organization("two", [[anna, "owner"], [bob, "owner"]]);
        organization("other", [[bob, "owner"], [anna, "admin"]]);

        const { ended, mail } = await deleteAccount("anna");

        expect(mail).not.toContain("Firma");
        expect(ended).toBe(DONE);
        expect(rolesIn("two")).toEqual({ [bob]: "owner" });
        expect(rolesIn("other")).toEqual({ [bob]: "owner" });
        expect(cancels()).toEqual([]);
    });

    it("decides by the team at the moment the link is opened", async () => {
        const [anna, bob] = [await person("anna"), await person("bob")];

        organization("solo", [[anna, "owner"]]);

        const { ended } = await deleteAccount("anna", () => {
            table("member").push({ createdAt: new Date(), id: "late", organizationId: "solo", role: "member", userId: bob });
        });

        expect(ended).toBe(DONE);
        expect(rolesIn("solo")).toEqual({ [bob]: "owner" });
    });

    it("deletes neither the organisation nor the account when the subscription cannot be ended", async () => {
        const [anna, bob] = [await person("anna"), await person("bob")];

        organization("solo", [[anna, "owner"]]);
        organization("team", [[anna, "owner"], [bob, "admin"]]);
        state.failing.add("payment:cancelAllForOrganization:team");

        expect((await deleteAccount("anna")).ended).toBe(FAILED);
        expect(organizations()).toEqual(["solo", "team"]);
        expect(table("user").map((user) => user["id"])).toEqual([anna, bob]);
        // Bob is no owner while the account is still there.
        expect(rolesIn("team")).toEqual({ [anna]: "owner", [bob]: "admin" });

        // The next try goes through.
        state.failing.clear();
        expect((await deleteAccount("anna")).ended).toBe(DONE);
        expect(organizations()).toEqual(["team"]);
    });
});

describe("handing an organisation over from the team screen", () => {
    it("closes the previous payer's billing portal when an owner is demoted after another owner was made", async () => {
        const [anna, bob] = [await person("anna"), await person("bob")];

        organization("team", [[anna, "owner"], [bob, "admin"]]);

        const cookie = await signIn("anna");
        const memberId = (userId: string): string => table("member").find((row) => row["organizationId"] === "team" && row["userId"] === userId)!["id"] as string;

        expect((await call("/organization/update-member-role", { body: { memberId: memberId(bob), organizationId: "team", role: "owner" }, cookie })).status).toBe(200);
        expect(state.calls.filter((entry) => entry.ref === "payment:forgetCustomer")).toHaveLength(0);

        expect((await call("/organization/update-member-role", { body: { memberId: memberId(anna), organizationId: "team", role: "admin" }, cookie })).status).toBe(200);
        expect(state.calls.filter((entry) => entry.ref === "payment:forgetCustomer").map((entry) => entry.args)).toEqual([{ organizationId: "team" }]);
    });
});

describe("a step that fails for one organisation", () => {
    it.each(["referrals:dropPayoutDetails:team", "payment:forgetCustomer:team", "payment:cancelAllForOrganization:solo"])("%s: the account stays and nobody has become an owner", async (failing) => {
        const [anna, bob] = [await person("anna"), await person("bob")];

        organization("team", [[anna, "owner"], [bob, "admin"]]);
        organization("solo", [[anna, "owner"]]);
        state.failing.add(failing);

        expect((await deleteAccount("anna")).ended).toBe(FAILED);
        expect(rolesIn("team")).toEqual({ [anna]: "owner", [bob]: "admin" });
        expect(organizations()).toEqual(["team", "solo"]);
        expect(table("user")).toHaveLength(2);
    });
});

describe("the way around it", () => {
    it("shows what becomes of each organisation before anything is asked for, by name only, and changes nothing", async () => {
        const [anna, bob] = [await person("anna"), await person("bob")];

        organization("solo", [[anna, "owner"]]);
        organization("team", [[anna, "owner"], [bob, "member"]]);
        organization("two", [[anna, "owner"], [bob, "owner"]]);

        const response = await call("/delete-user/preview", { cookie: await signIn("anna") });

        expect(await response.json()).toEqual({ deleted: [{ id: "solo", name: "Firma solo" }], handedOver: [{ id: "team", name: "Firma team", successor: "bob" }] });
        expect(rolesIn("team")).toEqual({ [anna]: "owner", [bob]: "member" });
        expect((await call("/delete-user/preview")).status).toBe(401);
    });

    it("works for a person without an organisation", async () => {
        await person("anna");

        expect(await (await call("/delete-user/preview", { cookie: await signIn("anna") })).json()).toEqual({ deleted: [], handedOver: [] });
        expect((await deleteAccount("anna")).ended).toBe(DONE);
        expect(table("user")).toEqual([]);
    });

    it("leads to a page that asks to sign in when the link is opened without a session, and the link still works afterwards", async () => {
        await person("anna");

        const cookie = await signIn("anna");

        mails = [];
        await call("/delete-user", { body: { callbackURL: DONE }, cookie });

        const link = /https?:\S+delete-user\S+/u.exec(mails.join("\n"))![0];

        expect((await call(link)).headers.get("location")).toBe("/auth/account-deletion?result=sign-in");
        expect(table("user")).toHaveLength(1);
        expect((await call(link, { cookie })).headers.get("location")).toBe(DONE);
    });

    it("leads to a page that says so when the link is made up or another person's", async () => {
        await person("anna");
        await person("bob");

        const cookie = await signIn("bob");

        expect((await call("/delete-user/callback?token=made-up", { cookie })).headers.get("location")).toBe(FAILED);

        mails = [];
        await call("/delete-user", { body: { callbackURL: DONE }, cookie: await signIn("anna") });

        expect((await call(/https?:\S+delete-user\S+/u.exec(mails.join("\n"))![0], { cookie })).headers.get("location")).toBe(FAILED);
        expect(table("user")).toHaveLength(2);
    });
});
