/**
 * Rate-limit functions — added by `lunora add ratelimit`.
 *
 * This file is YOURS: it's a normal Lunora module, copied into your project so
 * you own and edit it. Re-export the functions you want from your `lunora/`
 * entry so codegen picks them up — they surface in the generated `internal`
 * (server-only) namespace as `ratelimit/consume`, `ratelimit/check`,
 * `ratelimit/reset`, i.e. `internal.ratelimit.consume`.
 *
 * The actual limiting is done by `@lunora/ratelimit`'s `RateLimiter` over a
 * durable, `ctx.db`-backed store (see `./schema`). `consume` and `reset` are
 * mutations (they persist token state); `check` is a query (read-only peek).
 *
 * **These are `internal*` procedures, not public RPC, on purpose.** They are the
 * *management plane* of your limiter, and every one of them takes the bucket
 * `key` from the caller. Exposed as public RPC:
 *
 *   - `reset` lets anyone clear any bucket, which nullifies every limit the app
 *     enforces — the limiter becomes decorative.
 *   - `consume` lets anyone burn a *known victim's* bucket (their user id, their
 *     IP) and lock them out.
 *   - `check` is a free oracle over the same key space.
 *
 * No public guard fixes that: a guard on the management endpoints is itself
 * keyed by the caller, while the damage is done to *another* key. So these are
 * server-only. The way a request gets limited is the middleware — attach
 * `ratelimit.middleware` (or `rateLimit(...)` from `@lunora/ratelimit`) to the
 * procedures you actually want limited, where the key is derived server-side
 * from `ctx.auth.userId` / `ctx.ip` rather than taken from `args`:
 *
 * ```ts
 * export const sendInvite = mutation
 *     .input({ email: v.string() })
 *     .use(rateLimit(makeRateLimiter(ctx), "send", { key: (ctx) => ctx.auth.userId ?? ctx.ip ?? "anon" }))
 *     .mutation(async ({ args, ctx }) => { … });
 * ```
 *
 * Call these from your own handlers with `ctx.runMutation(internal.ratelimit.consume, …)`
 * once you have decided — server-side — which key the caller is allowed to touch.
 */
import type { RateLimitConfigMap, RateLimitStore, RateLimitValue } from "lunorash/ratelimit";
import { createDbStore, RateLimiter } from "lunorash/ratelimit";

import { internal } from "#lunora/_generated/internal.js";
import type { MutationCtx } from "#lunora/_generated/server.js";
import { internalMutation, internalQuery, v } from "#lunora/_generated/server.js";

import { limits, makeRateLimiter } from "./schema.js";

/** Validator for a configured limit name (e.g. `"send"`). */
const limitName = v.union(...(Object.keys(limits) as (keyof typeof limits)[]).map((name) => v.literal(name)));

/**
 * Consume capacity against a named limit for an optional sub-key (per user / IP
 * / team). Returns the limiter status: `{ ok, retryAfter, reason? }`. Persists
 * the new token state, so it must be a mutation.
 */
export const consume = internalMutation
    .input({
        count: v.optional(v.number()),
        key: v.optional(v.string().max(256)),
        name: limitName,
    })
    .mutation(async ({ args: { count, key, name }, ctx }) => makeRateLimiter(ctx).limit(name, { count, key }));

/**
 * Peek at whether a request would be permitted **without** consuming. Read-only,
 * so it's a query.
 */
export const check = internalQuery
    .input({
        count: v.optional(v.number()),
        key: v.optional(v.string().max(256)),
        name: limitName,
    })
    .query(async ({ args: { count, key, name }, ctx }) => makeRateLimiter(ctx).check(name, { count, key }));

/** Clear accounting for a `(name, key)` pair — e.g. on a successful login. */
export const reset = internalMutation
    .input({
        key: v.optional(v.string().max(256)),
        name: limitName,
    })
    .mutation(async ({ args: { key, name }, ctx }) => {
        await makeRateLimiter(ctx).reset(name, { key });

        return { ok: true as const };
    });

const bucketValue = v.object({ prev: v.optional(v.number()), ts: v.number(), value: v.number() });

const sameValue = (row: RateLimitValue | undefined, prior: RateLimitValue | undefined): boolean =>
    row === undefined || prior === undefined ? row === prior : row.value === prior.value && row.ts === prior.ts && row.prev === prior.prev;

/**
 * The bucket key for a per-caller limit: the server-trusted user, else the address. Never anything from `args`, which a
 * caller could rotate per request to get a fresh bucket each time. A function declaration, like `dbLimiter`: modules reached through
 * this one's own imports read it while they load.
 */
export function byCaller<TContext extends { auth: { userId?: string | null }; ip?: string | undefined }>(ctx: TContext): string {
    return ctx.auth.userId ?? ctx.ip ?? "anon";
}

/**
 * A limiter over the `ratelimit_buckets` table, for a mutation: `const limiter = dbLimiter(limits)`, then
 * `rateLimit(limiter, "name", { key: byCaller })`. Typed on the full `MutationCtx`, because `rateLimit` infers the handler's
 * context from it. A function declaration, not a `const`: modules that import this one call it while they load, and some of
 * them are reached through this module's own imports, so it has to exist before the module body has run.
 */
export function dbLimiter<Names extends string>(config: RateLimitConfigMap<Names>): (ctx: MutationCtx) => RateLimiter<Names> {
    return (ctx) => new RateLimiter<Names>({ config, store: createDbStore({ db: ctx.db as never, table: "ratelimit_buckets" }) });
}

/** One bucket, for {@link actionRateLimiter}'s store. */
export const readBucket = internalQuery.input({ key: v.string().max(512) }).query(async ({ args: { key }, ctx }): Promise<RateLimitValue | null> => {
    const row = await ctx.db
        .query("ratelimit_buckets")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();

    return row ? { prev: row.prev, ts: row.ts, value: row.value } : null;
});

/**
 * Write one bucket only while it still holds `prior` (no row for `null`), for {@link actionRateLimiter}'s store. The
 * read and the write share this mutation, so two actions racing on one key cannot both be admitted off the same read.
 */
export const writeBucket = internalMutation
    .input({ key: v.string().max(512), prior: v.union(bucketValue, v.null()), value: v.union(bucketValue, v.null()) })
    .mutation(async ({ args: { key, prior, value }, ctx }): Promise<boolean> => {
        const row = await ctx.db
            .query("ratelimit_buckets")
            .withIndex("by_key", (q) => q.eq("key", key))
            .first();

        if (!sameValue(row ? { prev: row.prev, ts: row.ts, value: row.value } : undefined, prior ?? undefined)) {
            return false;
        }

        if (value === null) {
            if (row) {
                await ctx.db.delete("ratelimit_buckets", row._id);
            }
        } else {
            // `prev` is only kept by sliding windows; a store patch refuses `undefined`, so it is left out instead.
            const fields = { ts: value.ts, value: value.value, ...(value.prev === undefined ? {} : { prev: value.prev }) };

            await (row ? ctx.db.patch("ratelimit_buckets", row._id, fields) : ctx.db.insert("ratelimit_buckets", { key, ...fields }));
        }

        return true;
    });

/** What an action context offers the store: it has no `db`, only calls into its shard. */
interface ActionRunner {
    runMutation: (reference: typeof internal.ratelimit.writeBucket, args: { key: string; prior: RateLimitValue | null; value: RateLimitValue | null }) => Promise<boolean>;
    runQuery: (reference: typeof internal.ratelimit.readBucket, args: { key: string }) => Promise<RateLimitValue | null>;
}

/**
 * A durable limiter for an action. An action has no `ctx.db`, so the buckets are read and written through the two
 * internal functions above, on the action's own shard, with a conditional write: the limiter re-reads and decides again
 * when another call moved the bucket in between. Use it as `rateLimit((ctx) => actionRateLimiter(ctx, config), "name")`.
 */
export const actionRateLimiter = <Names extends string>(ctx: ActionRunner, config: RateLimitConfigMap<Names>): RateLimiter<Names> => {
    const write = async (key: string, value: RateLimitValue | null, prior: RateLimitValue | null): Promise<boolean> =>
        ctx.runMutation(internal.ratelimit.writeBucket, { key, prior, value });
    const store: RateLimitStore = {
        delete: async (key) => {
            const current = await ctx.runQuery(internal.ratelimit.readBucket, { key });

            await write(key, null, current);
        },
        get: async (key) => (await ctx.runQuery(internal.ratelimit.readBucket, { key })) ?? undefined,
        set: async (key, value) => {
            const current = await ctx.runQuery(internal.ratelimit.readBucket, { key });

            await write(key, value, current);
        },
        setIf: async (key, value, prior) => write(key, value, prior ?? null),
    };

    return new RateLimiter<Names>({ config, store });
};

/**
 * Delete up to `batch` buckets, for an organisation's erasure. The table is unsharded, so a shard holds only its own
 * organisation's buckets; the caller runs on that shard and passes its `ctx`. Answers how many went and whether a full
 * batch was read.
 */
export const eraseShardBuckets = async (ctx: MutationCtx, batch: number): Promise<{ deleted: number; more: boolean }> => {
    const rows = await ctx.db.query("ratelimit_buckets").take(batch);

    await Promise.all(rows.map((row) => ctx.db.delete("ratelimit_buckets", row._id)));

    return { deleted: rows.length, more: rows.length === batch };
};

// Re-export the plugin so callers can `import { ratelimit } from "./ratelimit"`
// and attach the middleware: `c.mutation.use(ratelimit.middleware)`.
export { limits, ratelimit } from "./schema.js";
