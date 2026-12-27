import { lunoraTest } from "@lunora/testing";
import { describe, expect, it, vi } from "vitest";

import { action, internalAction, internalMutation, mutation, query, v } from "#lunora/_generated/server.js";
import { countSafely } from "../../lunora/lib/count-event";
import { rlsInternalMutation, rlsMutation, rlsQuery } from "../../lunora/policies/index";
import schema from "../../lunora/schema";

/**
 * The flip itself (`.rls("required")` in `lunora/schema.ts`), as the harness enforces it: this file is the one that fails when the line is taken out again. Each case is what the
 * stage-3 plan says the schema does to a function that has no step, or a step with no policy for what it does. The rows the real functions leave are read in `rls-stage-three-*.test.ts`.
 */

const ROOT = "__root__";
const refused = { code: "RLS_REQUIRED", name: "RlsRequiredError" };

describe("a schema that requires row-level security", () => {
    it("says so, and opts out of it for one table only", () => {
        const { rlsMode, tables } = schema as unknown as { rlsMode?: string; tables: Record<string, { isPublic?: boolean }> };

        expect(rlsMode).toBe("required");
        expect(Object.entries(tables).filter(([, table]) => table.isPublic === true).map(([name]) => name)).toEqual(["ratelimit_buckets"]);
    });

    it("refuses a plain function that reads or writes a protected table, before any row is touched, and lets it use the public table", async () => {
        const t = lunoraTest(schema, { shardKey: ROOT });
        const read = query.query(async ({ ctx }) => ctx.db.query("usage_counters").collect());
        const write = internalMutation.mutation(async ({ ctx }) => ctx.db.insert("usage_counters", { count: 1, expiresAt: 1, key: "k" }));
        const open = internalMutation.mutation(async ({ ctx }) => ctx.db.insert("ratelimit_buckets", { key: "k", ts: 1, value: 1 } as never));

        await expect(t.query(read, {})).rejects.toMatchObject(refused);
        await expect(t.run((ctx) => ctx.runMutation(write, {}))).rejects.toMatchObject(refused);
        expect(await t.run((ctx) => ctx.db.query("usage_counters").collect())).toEqual([]);

        await t.run((ctx) => ctx.runMutation(open, {}));
        expect(await t.run((ctx) => ctx.db.query("ratelimit_buckets").collect())).toHaveLength(1);
        t.close();
    });

    it("refuses a read that no step has a read policy for, and a write that no step has any policy for, even in a function that has a step", async () => {
        const t = lunoraTest(schema, { shardKey: ROOT });
        // The tenant list names `daily_counters` for a read only (the platform admin's): a write is refused, and so is a read of a table it does not name.
        const insertCounter = rlsMutation.mutation(async ({ ctx }) => ctx.db.insert("daily_counters", { count: 1, day: "2026-12-01", metric: "free_check_started" }));
        const readHosts = rlsQuery.query(async ({ ctx }) => ctx.db.query("trial_hosts").collect());

        await expect(t.mutation(insertCounter, {})).rejects.toMatchObject({ code: expect.stringMatching(/FORBIDDEN|RLS_REQUIRED/) });
        await expect(t.query(readHosts, {})).rejects.toMatchObject(refused);
        t.close();
    });

    it("lets a function with the system step write the table it names, and a mutation of the public builder not", async () => {
        const t = lunoraTest(schema, { shardKey: ROOT });
        const hold = rlsInternalMutation.input({ email: v.string() }).mutation(async ({ args, ctx }) => ctx.db.insert("invitation_holds", { email: args.email, expiresAt: 1, organizationId: "org_1" }));
        const plain = mutation.input({ email: v.string() }).mutation(async ({ args, ctx }) => ctx.db.insert("invitation_holds", { email: args.email, expiresAt: 1, organizationId: "org_1" }));

        await t.run((ctx) => ctx.runMutation(hold, { email: "a@example.de" }));
        await expect(t.mutation(plain, { email: "b@example.de" })).rejects.toMatchObject(refused);
        expect((await t.run((ctx) => ctx.db.query("invitation_holds").collect())).map((row) => row.email)).toEqual(["a@example.de"]);
        t.close();
    });

    // The payment webhook runs `ctx.payments.handleWebhook` in an action, and the package's store reaches the `payment_*` tables through the unguarded writer it finds under the action's own
    // guarded `ctx.db` (`rls-stage-three-payment.test.ts` reads the rows it writes). This is the other half: that `ctx.db` of an action IS guarded here, so those rows are not written by an unguarded harness.
    it("guards the `ctx.db` of an action too", async () => {
        const t = lunoraTest(schema, { shardKey: ROOT });
        const probe = internalAction.action(async ({ ctx }): Promise<string> => {
            try {
                await ctx.db.query("payment_subscriptions").collect();

                return "served";
            } catch (error) {
                return (error as { code?: string }).code ?? "other";
            }
        });
        const door = action.action(async ({ ctx }) => ctx.runAction(probe, {}));

        expect(await t.action(door, {})).toBe("RLS_REQUIRED");
        t.close();
    });

    // What makes this flip dangerous is not the refusal but the callers that swallow it: the count of an event, the snapshot of a check, the range cap. The refusal is a thrown
    // `RlsRequiredError`; `countSafely` turns it into a warning by code and the action goes on, so only a row tells.
    it("is swallowed by a caller that logs and goes on, which is why the rows of those callers are read", async () => {
        const t = lunoraTest(schema, { shardKey: ROOT });
        const plainIncrement = internalMutation.mutation(async ({ ctx }) => ctx.db.insert("daily_counters", { count: 1, day: "2026-12-01", metric: "free_check_started" }));
        const warn = vi.fn();

        await countSafely({ warn }, "free_check_started", () => t.run((ctx) => ctx.runMutation(plainIncrement, {})));

        expect(warn).toHaveBeenCalledWith("metrics.count_failed", { code: "RLS_REQUIRED", metric: "free_check_started" });
        expect(await t.run((ctx) => ctx.db.query("daily_counters").collect())).toEqual([]);
        t.close();
    });
});
