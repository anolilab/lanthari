import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * A client's access ends before the member does (plan 027, fix after review). The organisation's hooks are called as better-auth
 * calls them, with the shard and the member rows replaced by stand-ins, so the test can make the shard fail: when the clear
 * fails the removal, the leave and the account deletion must fail with it, because an open socket of the client keeps the role
 * it connected with and only the deleted rows stop it from reading.
 */

const shard = { calls: [] as { args: Record<string, unknown>; ref: string }[], failing: new Set<string>() };
/** The member rows of the stand-in database: `userId:organizationId` to role. */
const members = new Map<string, string>();

vi.mock("lunorash/runtime", () => ({
    createShardClient: () => ({
        call: async (ref: { __lunoraRef: string }, args: Record<string, unknown>) => {
            shard.calls.push({ args, ref: ref.__lunoraRef });

            if (shard.failing.has(ref.__lunoraRef)) {
                throw new Error("shard unreachable");
            }

            return ref.__lunoraRef === "abuse:take" ? { allowed: true } : null;
        },
    }),
}));

vi.mock("@lunora/auth", async (original) => ({
    ...(await original<typeof import("@lunora/auth")>()),
    createAuth: () => ({
        $context: Promise.resolve({
            adapter: {
                count: async () => 0,
                findMany: async ({ where }: { where: { field: string; value: string }[] }) => {
                    const userId = where.find((entry) => entry.field === "userId")?.value;

                    return [...members].filter(([key]) => key.startsWith(`${userId}:`)).map(([key, role]) => ({ organizationId: key.split(":")[1], role }));
                },
                findOne: async ({ where }: { where: { field: string; value: string }[] }) => {
                    const userId = where.find((entry) => entry.field === "userId")?.value;
                    const organizationId = where.find((entry) => entry.field === "organizationId")?.value;
                    const role = members.get(`${userId}:${organizationId}`);

                    return role === undefined ? null : { id: "m1", role };
                },
            },
        }),
    }),
    lunoraD1Adapter: () => ({}),
}));

vi.mock("better-auth/api", async (original) => ({
    ...(await original<typeof import("better-auth/api")>()),
    createAuthMiddleware: (handler: unknown) => handler,
    getSessionFromCtx: async (ctx: { session?: unknown }) => ctx.session ?? null,
}));

const { authOptions } = await import("../../lunora/auth/index");

const env = { BETTER_AUTH_SECRET: "a-secret-long-enough-for-the-test-instance-1234", DB: {}, SHARD: {} } as unknown as Parameters<typeof authOptions>[0];
const options = authOptions(env) as unknown as {
    hooks: { before: (ctx: Record<string, unknown>) => Promise<void> };
    user: { deleteUser: { beforeDelete: (user: { id: string }) => Promise<void> } };
};
const org = { id: "org_1" };
const clears = () => shard.calls.filter((call) => call.ref === "clients:clear");

beforeEach(() => {
    shard.calls.length = 0;
    shard.failing.clear();
    members.clear();
    members.set("c1:org_1", "client");
    members.set("s1:org_1", "member");
});

/** The organisation hooks better-auth was handed, as the plugin keeps them. */
const organizationHooks =
    (authOptions(env) as unknown as { plugins: { id: string; options?: { organizationHooks?: Record<string, (data: unknown) => Promise<void>> } }[] }).plugins.find((plugin) => plugin.id === "organization")?.options?.organizationHooks ?? {};

describe("removing a client", () => {
    it("clears the sites before the member row goes, and says it was a removal", async () => {
        await organizationHooks["beforeRemoveMember"]!({ member: { role: "client", userId: "c1" }, organization: org, user: {} });

        expect(clears()).toEqual([{ args: { organizationId: "org_1", removed: true, userId: "c1" }, ref: "clients:clear" }]);
    });

    it("stops the removal when the shard cannot clear the sites", async () => {
        shard.failing.add("clients:clear");

        await expect(organizationHooks["beforeRemoveMember"]!({ member: { role: "client", userId: "c1" }, organization: org, user: {} })).rejects.toMatchObject({ status: "INTERNAL_SERVER_ERROR" });
    });

    it("asks the shard nothing for a member who is no client", async () => {
        shard.failing.add("clients:clear");

        await organizationHooks["beforeRemoveMember"]!({ member: { role: "member", userId: "s1" }, organization: org, user: {} });

        expect(clears()).toEqual([]);
    });
});

describe("a client leaving", () => {
    const leave = (userId: string) => ({ body: { organizationId: "org_1" }, path: "/organization/leave", request: new Request("https://app.example/api/auth/organization/leave", { method: "POST" }), session: { session: {}, user: { id: userId } } });

    it("clears the sites first, and the leave fails with the clear", async () => {
        await options.hooks.before(leave("c1"));

        expect(clears()).toEqual([{ args: { actorId: "c1", organizationId: "org_1", removed: true, userId: "c1" }, ref: "clients:clear" }]);

        shard.failing.add("clients:clear");

        await expect(options.hooks.before(leave("c1"))).rejects.toMatchObject({ status: "INTERNAL_SERVER_ERROR" });
    });

    it("asks the shard nothing when a member who is no client leaves", async () => {
        shard.failing.add("clients:clear");
        await options.hooks.before(leave("s1"));

        expect(clears()).toEqual([]);
    });
});

describe("deleting the account of a client", () => {
    it("clears the sites of each organisation the person is a client of, before the account goes", async () => {
        members.set("c1:org_2", "client");
        members.set("c1:org_3", "member");
        await options.user.deleteUser.beforeDelete({ id: "c1" });

        expect(clears().map((call) => call.args["organizationId"]).sort()).toEqual(["org_1", "org_2"]);
    });

    it("stops the deletion when a shard cannot clear them", async () => {
        shard.failing.add("clients:clear");

        await expect(options.user.deleteUser.beforeDelete({ id: "c1" })).rejects.toMatchObject({ status: "INTERNAL_SERVER_ERROR" });
    });
});
