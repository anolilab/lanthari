import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it } from "vitest";

import { internalMutation, v } from "#lunora/_generated/server.js";
import crons from "../../lunora/crons";
import * as retention from "../../lunora/retention";
import * as saas from "../../lunora/saas/index";
import schema from "../../lunora/schema";

/**
 * The retention jobs that start on the root shard. The harness has no D1 behind the `.global()` `saas_organizations` table, so the
 * tests give the handlers a stand-in for that table's reader and writer and keep everything else (scheduler, other tables) real.
 */

const ROOT = "__root__";

interface Row {
    _id: string;
    name: string;
    organizationId: string;
    slug: string;
    status: string;
}

/** A page-by-page stand-in for `ctx.db.saas_organizations`: the rows a `where` of `status` and `name` selects, `limit` of them from the cursor on. */
const facade = (rows: Row[]) => {
    const log = {
        inserted: [] as Record<string, unknown>[],
        patched: [] as { id: string; patch: Record<string, unknown> }[],
        scheduled: [] as { args: Record<string, unknown>; path: string; shardKey: string | undefined }[],
    };
    const table = {
        findFirst: async ({ where }: { where: { organizationId: string } }) => rows.find((row) => row.organizationId === where.organizationId) ?? null,
        findMany: async ({ cursor, limit = 100, where }: { cursor?: string | null; limit?: number; where: { name?: { ne: string }; status: string | { ne: string } } }) => {
            const matching = rows.filter(
                (row) => (typeof where.status === "string" ? row.status === where.status : row.status !== where.status.ne) && (where.name === undefined || row.name !== where.name.ne),
            );
            const from = cursor === undefined || cursor === null ? 0 : Number(cursor);
            const page = matching.slice(from, from + limit);
            const end = from + page.length;

            return { continueCursor: end < matching.length ? String(end) : null, isDone: end >= matching.length, page };
        },
    };

    return { log, table };
};

/** Calls a function's handler on the root shard with the stand-in in place of the projection table. */
const withProjection = (rows: Row[]) => {
    const { log, table } = facade(rows);
    const run = internalMutation.input({ handler: v.string(), input: v.optional(v.any()) }).mutation(async ({ args, ctx }): Promise<unknown> => {
        // The cron and the scheduler arrive with no identity, and the policies of these functions must still read and write the projection.
        expect(ctx.auth.userId).toBeNull();

        const target = { blankDeletedNames: retention.blankDeletedNames, pruneOrganizations: retention.pruneOrganizations, syncOrganization: saas.syncOrganization }[args.handler] as unknown as {
            handler: (ctx: unknown, args: unknown) => Promise<unknown>;
        };
        // Under `.rls("required")` the writer of `ctx.db` is guarded, and the function's step finds the unguarded one under a symbol that the spread of an object drops. The stand-in keeps
        // the guarded methods (a table the step does not cover is still refused) and hangs an unguarded copy under that symbol for the tables it does cover.
        const guarded = ctx.db as unknown as Record<symbol, typeof ctx.db | undefined>;
        const unwrap = Symbol.for("lunora.ctxdb.rls-unwrap");
        const standInOver = (base: typeof ctx.db) => ({
            findFirst: async (name: string, options: { where: { organizationId: string } }) => (name === "saas_organizations" ? table.findFirst(options) : base.findFirst(name as never, options as never)),
            findMany: async (name: string, options: Parameters<typeof table.findMany>[0]) => (name === "saas_organizations" ? table.findMany(options) : base.findMany(name as never, options as never)),
            get: async (name: string, id: string) => (name === "saas_organizations" ? (rows.find((row) => row._id === id) ?? null) : base.get(name as never, id as never)),
            insert: async (name: string, value: Record<string, unknown>) => (name === "saas_organizations" ? void log.inserted.push(value) : base.insert(name as never, value as never)),
            patch: async (name: string, id: string, patch: Record<string, unknown>) => {
                if (name === "saas_organizations") {
                    log.patched.push({ id, patch });
                    Object.assign(rows.find((row) => row._id === id) ?? {}, patch);

                    return;
                }

                await base.patch(name as never, id as never, patch as never);
            },
        });
        const unguarded = (guarded[unwrap] ?? ctx.db) as typeof ctx.db;
        // The function's policy step reads and writes a table it covers through the writer under `ctx.db`, not through the facade: the stand-in is on both.
        const db = Object.defineProperty({ ...ctx.db, ...standInOver(ctx.db), saas_organizations: table }, unwrap, { value: { ...unguarded, ...standInOver(unguarded), saas_organizations: table } });
        // The fake scheduler does not say which shard a job was addressed to; this does.
        const scheduler = Object.create(ctx.scheduler, {
            runAfter: {
                value: async (delay: number, ref: { __lunoraRef: string }, jobArgs: Record<string, unknown>, options?: { shardKey?: string }) => {
                    log.scheduled.push({ args: jobArgs, path: ref.__lunoraRef, shardKey: options?.shardKey });

                    return ctx.scheduler.runAfter(delay, ref as never, jobArgs as never, options as never);
                },
            },
        });

        // Enumerable: the policy step of the function builds its own context from the own enumerable properties of this one.
        return target.handler(Object.create(ctx, { db: { enumerable: true, value: db }, scheduler: { enumerable: true, value: scheduler } }), args.input ?? {});
    });

    return { log, run };
};

let opened: { close: () => void }[] = [];

afterEach(() => {
    for (const harness of opened) {
        harness.close();
    }

    opened = [];
});

const root = () => {
    const t = lunoraTest(schema, { shardKey: ROOT });

    opened.push(t);

    return t;
};

const row = (index: number, status = "active", name = `Firma ${String(index)}`): Row => ({ _id: `row_${String(index)}`, name, organizationId: `org_${String(index)}`, slug: `firma-${String(index)}`, status });

describe("the fan-out to the organisations' shards", () => {
    it("hands one job to the shard of every organisation that is not deleted", async () => {
        const t = root();
        const { log, run } = withProjection([row(1), row(2, "deleted"), row(3)]);

        expect(await t.run((ctx) => ctx.runMutation(run, { handler: "pruneOrganizations" }))).toEqual({ organizations: 2 });
        expect(log.scheduled.map((job) => [job.path, job.args["organizationId"], job.shardKey])).toEqual([
            ["runs:pruneOrganization", "org_1", "org_1"],
            ["runs:pruneOrganization", "org_3", "org_3"],
        ]);
    });

    it("walks a list longer than a page, a page at a time, and each organisation once", async () => {
        const t = root();
        const { log, run } = withProjection(Array.from({ length: 120 }, (_, index) => row(index)));
        let cursor: string | undefined;
        let pages = 0;

        do {
            const before = log.scheduled.length;

            // eslint-disable-next-line no-await-in-loop -- each page starts where the job of the one before said
            await t.run((ctx) => ctx.runMutation(run, { handler: "pruneOrganizations", input: cursor === undefined ? {} : { cursor } }));
            pages += 1;

            const next = log.scheduled.slice(before).find((job) => job.path === "retention:pruneOrganizations");

            // The next page is asked for on the root shard.
            expect(next === undefined || next.shardKey === ROOT).toBe(true);
            cursor = next === undefined ? undefined : (next.args["cursor"] as string);
        } while (cursor !== undefined && pages < 10);

        const handed = log.scheduled.filter((job) => job.path === "runs:pruneOrganization").map((job) => job.args["organizationId"]);

        expect(pages).toBe(3);
        expect(handed).toHaveLength(120);
        expect(new Set(handed).size).toBe(120);
    });

    it("runs on the root shard only", async () => {
        const t = lunoraTest(schema, { shardKey: "org_1" });

        opened.push(t);
        await expect(t.run((ctx) => ctx.runMutation(retention.pruneOrganizations, {}))).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.run((ctx) => ctx.runMutation(retention.blankDeletedNames, {}))).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("is started every night by crons", () => {
        const paths = crons.jobs().map((job) => job.functionPath);

        expect(paths).toEqual(expect.arrayContaining(["retention:pruneOrganizations", "retention:blankDeletedNames", "abuse:sweep", "session_cleanup:purge", "trials:prune"]));
        // `wrangler.jsonc` has the one trigger `0 3 * * *`: a job at any other time would never run.
        expect(new Set(crons.jobs().map((job) => job.cron))).toEqual(new Set(["0 3 * * *"]));
    });
});

describe("the name of a deleted organisation", () => {
    it("is taken off the projection row when the organisation is deleted", async () => {
        const t = root();
        const rows = [row(1, "active", "Kunde GmbH")];
        const { log, run } = withProjection(rows);

        await t.run((ctx) => ctx.runMutation(run, { handler: "syncOrganization", input: { name: "Kunde GmbH", organizationId: "org_1", slug: "kunde", status: "deleted" } }));

        expect(log.patched).toHaveLength(1);
        expect(log.patched[0]?.patch).toMatchObject({ name: "", status: "deleted" });
        expect(JSON.stringify(rows)).not.toContain("Kunde GmbH");
    });

    it("is not written either when the organisation was never projected", async () => {
        const t = root();
        const { log, run } = withProjection([]);

        await t.run((ctx) => ctx.runMutation(run, { handler: "syncOrganization", input: { name: "Kunde GmbH", organizationId: "org_9", slug: "kunde", status: "deleted" } }));

        expect(log.inserted).toHaveLength(1);
        expect(log.inserted[0]).toMatchObject({ name: "", organizationId: "org_9", status: "deleted" });
        expect(JSON.stringify(log.inserted)).not.toContain("Kunde GmbH");
    });

    it("takes the organisation's trial, referral code and hosts with it: the trial row stays marked deleted, the code is marked, the hosts go", async () => {
        const t = root();
        const { run } = withProjection([row(1, "active", "Kunde GmbH")]);

        await t.run(async (ctx) => {
            await ctx.db.insert("trials", { endsAt: Date.now() + 1000, locale: "de", organizationId: "org_1", startsAt: Date.now() - 1000, updatedAt: Date.now(), userId: "u_1" });
            await ctx.db.insert("trials", { endsAt: Date.now() + 1000, locale: "de", organizationId: "org_2", startsAt: Date.now() - 1000, updatedAt: Date.now(), userId: "u_2" });
            await ctx.db.insert("referral_codes", { code: "ABCD2345", createdAt: 1, earnedMinor: 0, organizationId: "org_1", paidMinor: 0 });
            await ctx.db.insert("org_hosts", { createdAt: 1, host: "kunde.example.de", organizationId: "org_1" });
            await ctx.db.insert("org_hosts", { createdAt: 1, host: "andere.example.de", organizationId: "org_2" });
        });
        await t.run((ctx) => ctx.runMutation(run, { handler: "syncOrganization", input: { name: "Kunde GmbH", organizationId: "org_1", slug: "kunde", status: "deleted" } }));

        const trials = await t.run((ctx) => ctx.db.query("trials").collect());

        expect(trials.find((trial) => trial.organizationId === "org_1")?.deletedAt).toBeTypeOf("number");
        expect(trials.find((trial) => trial.organizationId === "org_2")?.deletedAt).toBeUndefined();
        expect((await t.run((ctx) => ctx.db.query("referral_codes").collect())).map((code) => [code.organizationId, typeof code.deletedAt])).toEqual([["org_1", "number"]]);
        expect((await t.run((ctx) => ctx.db.query("org_hosts").collect())).map((host) => host.organizationId)).toEqual(["org_2"]);
    });

    it("is emptied on the rows that were deleted before, a batch at a time", async () => {
        const t = root();
        const rows = [row(1, "deleted", "Alt GmbH"), row(2, "deleted", ""), row(3, "active", "Neu GmbH")];
        const { run } = withProjection(rows);

        expect(await t.run((ctx) => ctx.runMutation(run, { handler: "blankDeletedNames" }))).toEqual({ blanked: 1 });
        expect(rows.map((entry) => entry.name)).toEqual(["", "", "Neu GmbH"]);
        expect(t.scheduler.list()).toHaveLength(0);
    });

    it("schedules itself again after a full batch", async () => {
        const t = root();
        const rows = Array.from({ length: 100 }, (_, index) => row(index, "deleted", "Alt GmbH"));
        const { log, run } = withProjection(rows);

        expect(await t.run((ctx) => ctx.runMutation(run, { handler: "blankDeletedNames" }))).toEqual({ blanked: 100 });
        expect(log.scheduled.map((job) => [job.path, job.shardKey])).toEqual([["retention:blankDeletedNames", ROOT]]);
    });
});
