import { lunoraTest } from "@lunora/testing";
import { createPolicyDsl, defineSchema, defineTable, definePolicies, rls, v } from "lunorash/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { query } from "#lunora/_generated/server.js";

/**
 * What a policy that reads a RELATION does in this version of Lunora, on a small schema of its own: a document is seen by the members of its group
 * (`docs.members`, joined by a field that is not the primary key, as `sites` to `client_contacts` through `clientId` would be).
 *
 * This is why the policies of the per-organisation tables name no relation: the predicate filters through the facade (`findMany`) and through `get`,
 * but `query().withIndex(...)`, which the app reads every table by, comes back EMPTY, with no error. A client policy on `sites` built on the relation
 * would show every client an empty list. Should a later version resolve it there, the third case fails, and the stricter rule can be tried.
 */

vi.mock("cloudflare:workers", () => ({ env: {} }));

const schema = defineSchema({
    docs: defineTable({ groupId: v.id("groups"), title: v.string() }).relations((r) => ({ members: r.many("members", { field: "groupId", references: "groupId" }) })),
    groups: defineTable({ name: v.string() }),
    members: defineTable({ groupId: v.id("groups"), userId: v.string() }),
});

const definePolicy = createPolicyDsl<any, any, any>();
const policies = definePolicies<any>([definePolicy({ on: "read", table: "docs", when: ({ auth }: { auth: { userId: string | null } }) => ({ members: { some: { userId: auth.userId as string } } }) as never })]);
const guarded = query.use(rls<any>(policies));
const throughQuery = guarded.query(async ({ ctx }) => (await (ctx.db as any).query("docs").collect()).map((row: { title: string }) => row.title));
const throughFacade = guarded.query(async ({ ctx }) => ((await (ctx.db as any).docs.findMany({})) as { page: { title: string }[] }).page.map((row) => row.title));
const throughGet = guarded.input({ id: v.id("docs") }).query(async ({ args, ctx }) => ((await (ctx.db as any).get("docs", args.id)) as { title: string } | null)?.title ?? null);

let current: { close: () => void } | undefined;

afterEach(() => {
    current?.close();
    current = undefined;
});

const seeded = async () => {
    const t = lunoraTest(schema, {});

    current = t;

    const ids = await t.run(async (ctx) => {
        const a = await ctx.db.insert("groups", { name: "A" });
        const b = await ctx.db.insert("groups", { name: "B" });

        await ctx.db.insert("members", { groupId: a, userId: "u1" });
        await ctx.db.insert("members", { groupId: b, userId: "u2" });

        const docA = await ctx.db.insert("docs", { groupId: a, title: "of A" });

        await ctx.db.insert("docs", { groupId: b, title: "of B" });

        return { docA };
    });

    return { ids, t };
};

describe("a relation predicate in a read policy", () => {
    it("filters a read through the facade", async () => {
        const { t } = await seeded();

        expect(await t.withIdentity({ userId: "u1" }).query(throughFacade as never, {} as never)).toEqual(["of A"]);
        expect(await t.withIdentity({ userId: "u2" }).query(throughFacade as never, {} as never)).toEqual(["of B"]);
        expect(await t.withIdentity({ userId: "nobody" }).query(throughFacade as never, {} as never)).toEqual([]);
    });

    it("filters a read by id", async () => {
        const { ids, t } = await seeded();

        expect(await t.withIdentity({ userId: "u1" }).query(throughGet as never, { id: ids.docA } as never)).toBe("of A");
        expect(await t.withIdentity({ userId: "u2" }).query(throughGet as never, { id: ids.docA } as never)).toBeNull();
    });

    it("returns NOTHING, without an error, through query(): the path every read of the app takes", async () => {
        const { t } = await seeded();

        expect(await t.withIdentity({ userId: "u1" }).query(throughQuery as never, {} as never)).toEqual([]);
    });
});
