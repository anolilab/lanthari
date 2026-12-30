import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LUNORA_FUNCTIONS } from "../../lunora/_generated/functions";
import schema from "../../lunora/schema";

/**
 * The better-auth hooks of `lunora/auth/index.ts` that call the root and organisation shards (`createShardClient(...).call(internal.x.y, ...)`), run against the real internal
 * functions on in-memory shards. These hooks swallow what the shard says (`startTrial`, `countOnRoot`, `releaseInvitationSeat` and `checkRangeCap` log it, drop it or let the request
 * through), so a function the schema refuses would not fail a sign-up: it would leave no trial, no count, no seat hold. Every case reads the ROWS the hook left.
 *
 * What is not covered: better-auth itself (its adapter is a stand-in with the two calls the hooks make), the organisation projection (`saas_organizations` lives in D1, which the
 * harness has no copy of: the hook logs that and goes on, as it does when D1 fails), and `payment.seatAllowance`, an action that needs the payment provider (a fixed allowance answers).
 */

const shared = vi.hoisted(() => ({
    allowance: 2 as number | null,
    dispatch: undefined as undefined | ((shardKey: string, reference: { __lunoraRef: string }, args: Record<string, unknown>) => Promise<unknown>),
    members: [] as { organizationId: string; role: string }[],
    staff: 1,
}));

vi.mock("lunorash/runtime", () => ({
    createShardClient: (_namespace: unknown, options: { shardKey: string }) => ({ call: (reference: { __lunoraRef: string }, args: Record<string, unknown>) => shared.dispatch!(options.shardKey, reference, args) }),
}));

vi.mock("@lunora/auth", async (original) => ({
    ...(await original<typeof import("@lunora/auth")>()),
    createAuth: () => ({ $context: Promise.resolve({ adapter: { count: async () => shared.staff, deleteMany: async () => 0, findMany: async () => shared.members, findOne: async () => null } }) }),
    lunoraD1Adapter: () => ({}),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));

const { authOptions } = await import("../../lunora/auth/index");
const { hashVisitor } = await import("../../lunora/lib/visitor-hash");

const ROOT = "__root__";
const ORG = "org_1";
const T0 = Date.UTC(2026, 11, 1, 10);

type Hook = (input: Record<string, unknown>) => Promise<void>;
type Hooks = Record<"afterCancelInvitation" | "afterCreateOrganization" | "beforeCreateInvitation", Hook>;

const shards = new Map<string, ReturnType<typeof lunoraTest>>();
const shard = (key: string) => {
    let found = shards.get(key);

    if (found === undefined) {
        found = lunoraTest(schema, { shardKey: key });
        shards.set(key, found);
    }

    return found;
};

type Registered = { kind: "action" | "mutation" | "query" };

shared.dispatch = async (shardKey, reference, args) => {
    // The one action that needs the payment provider.
    if (reference.__lunoraRef === "payment:seatAllowance") {
        return shared.allowance;
    }

    const registered = LUNORA_FUNCTIONS[reference.__lunoraRef] as unknown as Registered & object;

    return shard(shardKey).run((ctx) => (registered.kind === "mutation" ? ctx.runMutation(registered as never, args as never) : registered.kind === "query" ? ctx.runQuery(registered as never, args as never) : ctx.runAction(registered as never, args as never)));
};

const hooks = (): Hooks => {
    const options = authOptions({ BETTER_AUTH_SECRET: "a-secret-long-enough-for-the-test-instance-1234", DB: {}, SHARD: {} } as never) as unknown as { plugins: { id: string; options?: { organizationHooks?: Hooks } }[] };

    return options.plugins.find((plugin) => plugin.id === "organization")!.options!.organizationHooks!;
};

const rows = <Name extends "daily_counters" | "invitation_holds" | "terms_acceptances" | "trials">(key: string, table: Name) => shard(key).run((ctx) => ctx.db.query(table).collect());

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    shared.allowance = 2;
    shared.members = [];
    shared.staff = 1;
});

afterEach(() => {
    for (const t of shards.values()) {
        t.close();
    }

    shards.clear();
    vi.useRealTimers();
});

describe("afterCreateOrganization", () => {
    const organization = { id: ORG, metadata: { businessConfirmed: true, companyName: "Muster GmbH" }, name: "Muster", slug: "muster" };

    it("leaves the terms acceptance on the new organisation's shard, the Pro trial on the root and the day's organisation count", async () => {
        await hooks().afterCreateOrganization({ organization, user: { id: "u_owner" } });

        expect(await rows(ORG, "terms_acceptances")).toMatchObject([{ companyName: "Muster GmbH", organizationId: ORG, userId: "u_owner" }]);

        const trials = await rows(ROOT, "trials");

        expect(trials).toHaveLength(1);
        expect(trials[0]).toMatchObject({ locale: "de", organizationId: ORG, startsAt: T0, userId: "u_owner" });
        expect(trials[0]!.endsAt).toBeGreaterThan(T0);

        // The count of the hook itself (`countOnRoot`). The trial's own count is a job the mutation hands to the scheduler after its commit, which this harness does not run.
        expect((await rows(ROOT, "daily_counters")).map(({ count, metric }) => ({ count, metric }))).toEqual([{ count: 1, metric: "organization_created" }]);
    });

    it("gives a second organisation of the same person no second trial", async () => {
        await hooks().afterCreateOrganization({ organization, user: { id: "u_owner" } });
        await hooks().afterCreateOrganization({ organization: { ...organization, id: "org_2" }, user: { id: "u_owner" } });

        expect((await rows(ROOT, "trials")).map((row) => row.organizationId)).toEqual([ORG]);
    });
});

describe("the seat hold of an invitation", () => {
    const invite = (email: string, role = "member") => hooks().beforeCreateInvitation({ invitation: { email, role }, organization: { id: ORG } });

    it("writes one hold per address on the root shard, renews it for the same address, and refuses an address once members and holds fill the seats", async () => {
        await invite("Neu@Beispiel.de");

        const [hold, ...others] = await rows(ROOT, "invitation_holds");

        expect(others).toEqual([]);
        expect(hold).toMatchObject({ email: "neu@beispiel.de", organizationId: ORG });
        expect(hold!.expiresAt).toBe(T0 + 48 * 3_600_000);

        // The same address again: the hold is renewed, not doubled.
        vi.setSystemTime(T0 + 3_600_000);
        await invite("neu@beispiel.de");

        const renewed = await rows(ROOT, "invitation_holds");

        expect(renewed).toHaveLength(1);
        expect(renewed[0]!.expiresAt).toBe(T0 + 3_600_000 + 48 * 3_600_000);

        // One member and one live hold fill the two seats: another address is refused, and no row is written for it.
        await expect(invite("noch-einer@beispiel.de")).rejects.toMatchObject({ body: { message: expect.stringContaining("every seat") }, status: "FORBIDDEN" });
        expect((await rows(ROOT, "invitation_holds")).map((row) => row.email)).toEqual(["neu@beispiel.de"]);
    });

    it("gives the seat back when the invitation is cancelled", async () => {
        await invite("neu@beispiel.de");
        await invite("alt@beispiel.de").catch(() => undefined);
        shared.allowance = 5;
        await invite("alt@beispiel.de");

        expect((await rows(ROOT, "invitation_holds")).map((row) => row.email).toSorted()).toEqual(["alt@beispiel.de", "neu@beispiel.de"]);

        await hooks().afterCancelInvitation({ invitation: { email: "Neu@Beispiel.de", role: "member" }, organization: { id: ORG } });

        expect((await rows(ROOT, "invitation_holds")).map((row) => row.email)).toEqual(["alt@beispiel.de"]);
    });

    it("takes no seat for a client's invitation (it is held on the organisation's own shard)", async () => {
        await invite("kunde@beispiel.de", "client").catch(() => undefined);

        expect(await rows(ROOT, "invitation_holds")).toEqual([]);
    });
});

describe("the cap on organisations from one address range (hooks.before)", () => {
    const before = (ip: string, path = "/organization/create", secret = "a-secret-long-enough-for-the-test-instance-1234") => {
        const options = authOptions({ BETTER_AUTH_SECRET: secret, DB: {}, SHARD: {} } as never) as unknown as { hooks: { before: (input: unknown) => Promise<unknown> } };

        return options.hooks.before({ context: {}, headers: new Headers({ "cf-connecting-ip": ip }), path, request: new Request(`https://lanthari.test/api/auth${path}`, { headers: { "cf-connecting-ip": ip }, method: "POST" }) });
    };

    const usage = () => shard(ROOT).run((ctx) => ctx.db.query("usage_counters").collect());
    // The key of a range as the hook makes it: the keyed hash of the range (never the range) and the day's window number.
    const rangeKey = async (range: string) => `org:range:${await hashVisitor("a-secret-long-enough-for-the-test-instance-1234", range)}:${String(Math.floor(T0 / 86_400_000))}`;

    it("counts each organisation made from a /24 on the range's daily counter, and refuses the eleventh with the range's message while the counter stays at the cap", async () => {
        for (let index = 0; index < 10; index += 1) {
            // eslint-disable-next-line no-await-in-loop -- the counter must see them one after the other
            await before(`203.0.113.${String(index + 1)}`);
        }

        expect((await usage()).map(({ count, key }) => ({ count, key }))).toEqual([{ count: 10, key: await rangeKey("203.0.113.0/24") }]);
        expect((await usage()).map(({ key }) => key).join()).not.toContain("203.0.113");

        await expect(before("203.0.113.77")).rejects.toMatchObject({ body: { code: "ORGANIZATION_RANGE_LIMIT" }, status: "TOO_MANY_REQUESTS" });
        expect((await usage()).map(({ count }) => count)).toEqual([10]);

        // Another range has its own counter, and the counter's window is the day: the next day starts again.
        await before("198.51.100.4");
        expect((await usage()).map(({ count }) => count).toSorted()).toEqual([1, 10]);

        vi.setSystemTime(T0 + 86_400_000);
        await before("203.0.113.77");
        const hashed = await hashVisitor("a-secret-long-enough-for-the-test-instance-1234", "203.0.113.0/24");

        expect((await usage()).filter(({ key }) => key.startsWith(`org:range:${hashed}:`)).map(({ count }) => count).toSorted()).toEqual([1, 10]);
    });

    it("counts nothing, and stores no address, when the Worker has no secret to key the range with, and still lets the organisation be made", async () => {
        await before("203.0.113.9", "/organization/create", "");

        expect(await usage()).toEqual([]);
    });

    it("counts nothing for another route or for a request with no address", async () => {
        await before("203.0.113.9", "/sign-up/email");
        await before("");

        expect(await usage()).toEqual([]);
    });
});

describe("the sign-up count (databaseHooks.user.create.after)", () => {
    const after = (path: string) => {
        const options = authOptions({ BETTER_AUTH_SECRET: "a-secret-long-enough-for-the-test-instance-1234", DB: {}, SHARD: {} } as never) as unknown as {
            databaseHooks: { user: { create: { after: (user: unknown, context: unknown) => Promise<void> } } };
        };

        return options.databaseHooks.user.create.after({ id: "u_1" }, { path });
    };

    it("leaves one row per sign-up on the day's counter, and none for an account an administrator made", async () => {
        await after("/sign-up/email");
        await after("/sign-up/email");
        await after("/admin/create-user");

        expect((await rows(ROOT, "daily_counters")).map(({ count, day, metric }) => ({ count, day, metric }))).toEqual([{ count: 2, day: "2026-12-01", metric: "sign_up_completed" }]);
    });
});

describe("deleting an account (deleteUser.afterDelete)", () => {
    it("tells the organisation's feed the member left and frees the person's trial, on the shards that hold them", async () => {
        const options = authOptions({ BETTER_AUTH_SECRET: "a-secret-long-enough-for-the-test-instance-1234", DB: {}, SHARD: {} } as never) as unknown as {
            user: { deleteUser: { afterDelete: (user: { id: string }) => Promise<void>; beforeDelete: (user: { id: string }) => Promise<void> } };
        };

        // The trial the person's organisation got, and the membership the adapter reports for them (a member, not the last owner, and not a client).
        await hooks().afterCreateOrganization({ organization: { id: ORG, metadata: { businessConfirmed: true, companyName: "Muster GmbH" }, name: "Muster", slug: "muster" }, user: { id: "u_gone" } });
        shared.members = [{ organizationId: ORG, role: "member" }];

        await options.user.deleteUser.beforeDelete({ id: "u_gone" });
        await options.user.deleteUser.afterDelete({ id: "u_gone" });

        expect((await rows(ROOT, "trials")).map((row) => row.userId)).toEqual(["deleted-account"]);
        expect(await shard(ORG).run((ctx) => ctx.db.query("saas_activity").collect())).toMatchObject([{ action: "member.left", organizationId: ORG, subjectId: "u_gone" }]);
    });
});
