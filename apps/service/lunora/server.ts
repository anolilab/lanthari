import type { D1DatabaseLike } from "@lunora/d1";
import type { DurableObjectNamespaceLike } from "@lunora/scheduler";
import { LunoraError } from "@lunora/errors";
import type { EntitlementsConfig, PaymentAdapter } from "@lunora/payment";
import { createCreemAdapter } from "@lunora/payment/creem";
import type { ShardNamespaceLike, WorkerOptions } from "lunorash/runtime";

import { authOptions, getAuth } from "./auth/index.js";
import { authorizeShard, resolveIdentity } from "./authorize-shard.js";
import { defineApp } from "./_generated/app.js";
import http from "./http.js";
import { shareIdentity } from "./lib/share-token.js";
import type { ShotsBucket } from "./lib/shots.js";
import type { LimitEnv } from "./lib/address-limit.js";
import { limitByAddress } from "./lib/address-limit.js";
import { redirectOf } from "./lib/moved-addresses.js";
import { pageRequest, variesByAccept } from "./lib/page-accept.js";
import { apiIdentity } from "./api/identity.js";
import { mcpIdentity } from "./mcp/identity.js";
import { createDevPaymentAdapter, isDevPayments } from "./payment/dev-provider.js";
import { observePaymentEvent } from "./payment/observe.js";
import { entitlementsFromPlans, PLANS } from "./plans.js";

interface Env extends Record<string, unknown> {
    ADMIN_REVOCATIONS: ShardNamespaceLike;
    BETTER_AUTH_SECRET: string;
    BETTER_AUTH_URL?: string;
    // Typed rather than `unknown`: `.global(...)` takes the binding itself, so an
    // untyped `DB` is a TS2322 at the chain rather than a cast inside it.
    DB: D1DatabaseLike;
    SCHEDULER: DurableObjectNamespaceLike & ShardNamespaceLike;
    SHARD: ShardNamespaceLike;
    /** The live set of organisation shards per sharded table, which the backup fans out over. */
    SHARD_REGISTRY: ShardNamespaceLike;
    // Optional: an app that has not wired billing yet still serves every other
    // function. Only a payment call needs them — see `paymentAdapter`.
    CREEM_API_KEY?: string;
    /** `test` talks to Creem's sandbox (`test-api.creem.io`); anything else, or unset in production, is live. */
    CREEM_SERVER?: string;
    CREEM_WEBHOOK_SECRET?: string;
    /** Bearer token for the `/_lunora/admin/*` endpoints; the scheduled backup runs under it. Unset: no admin endpoint answers and no backup runs. */
    LUNORA_ADMIN_TOKEN?: string;
    /** The R2 bucket the nightly backup writes to (`wrangler.jsonc` `r2_buckets`). */
    BACKUP_BUCKET?: WorkerOptions["backupStore"];
    /** The R2 bucket the pictures of findings are kept in (`wrangler.jsonc` `r2_buckets`, `lunora/lib/shots.ts`). Unbound: no check takes pictures. */
    SHOTS_BUCKET?: ShotsBucket;
}

/** When the backup runs, UTC. A string literal, so codegen and deploy register the trigger. */
const BACKUP_CRON = "0 3 * * *";

/**
 * Plan ids → what they unlock, for `ctx.payments.check` — derived from the one
 * catalog the pricing page also renders (`lunora/plans.ts`), so the two cannot
 * disagree. The free plan has no price, so it grants nothing here: a tenant
 * with no subscription is on it by definition.
 *
 * `lunora/payment/index.ts` checks `checks` against the per-plan allowance in
 * the catalog. The other features are not called by the kit; gate one where it is
 * served, from an action on the root shard (the billing tables live there), e.g.
 * `(await ctx.payments.check({ featureId: "export", referenceId: organizationId })).allowed`.
 */
const ENTITLEMENTS: EntitlementsConfig = entitlementsFromPlans(PLANS);

/**
 * The Creem adapter, built once per isolate.
 *
 * The runtime calls the `.payment()` factory for every function context, not
 * just the ones that touch `ctx.payments`, so the adapter must not need the key
 * to be built: an unset key would make EVERY call throw. The `client` loader runs on
 * the first payment call instead, so a missing key fails that call with a message that
 * says what to set (and the next call retries), and `creem` is imported there rather than
 * evaluated at Worker startup. An empty webhook secret verifies nothing: every webhook is refused.
 */
let creemAdapter: PaymentAdapter | undefined;
let devAdapter: PaymentAdapter | undefined;

const paymentAdapter = (env: Env): PaymentAdapter => {
    // The dev provider: development only, and only when `.dev.vars` asks for it (`lunora/payment/dev-provider.ts`). A
    // production build replaces `import.meta.env.DEV` with false and drops this branch and the module with it.
    if (import.meta.env.DEV && isDevPayments(env)) {
        devAdapter ??= createDevPaymentAdapter(env);

        return devAdapter;
    }

    creemAdapter ??= createCreemAdapter({
        client: async () => {
            if (!env.CREEM_API_KEY) {
                throw new LunoraError(
                    "NOT_IMPLEMENTED",
                    "payments are not configured — set CREEM_API_KEY (and CREEM_WEBHOOK_SECRET) in .dev.vars or as a secret",
                );
            }

            const { Creem } = await import("creem");

            return new Creem({ apiKey: env.CREEM_API_KEY, server: env.CREEM_SERVER === "test" ? "test" : "prod" });
        },
        webhookSecret: env.CREEM_WEBHOOK_SECRET ?? "",
    });

    return creemAdapter;
};

/*
 * The SSR fallback is the last route of `lunora/http.ts`, not added here: adding a route to the imported router from this
 * module broke every request after a hot reload in dev ("Can not add a route since the matcher is already built"), because
 * this module re-ran against a router that had already served requests.
 */

/**
 * The worker, and the two callbacks that make tenant-per-shard real.
 *
 * `resolveIdentity` turns the better-auth session into the claim set declared in
 * `lunora/identity.ts`. The runtime validates it against that contract before it
 * becomes `ctx.auth`, and `onInvalid: "reject"` means a malformed claim set
 * fails closed with a 401 rather than arriving as an anonymous caller.
 *
 * `authorizeShard` is the boundary itself. Every sharded table in this app is
 * `.shardBy("organizationId")`, so the shard key IS the tenant id — a caller may
 * enter their active organisation's shard and no other. The client names the
 * shard (`{ shardKey: organizationId }`, read from `api.saas.me`); this is what
 * stops it naming someone else's.
 */
const app = defineApp<Env>()
    .shard((env) => env.SHARD)
    // The admin token the scheduled backup (below) runs under. The `/_lunora/admin/*` endpoints answer only to it; with
    // no token set they refuse every call.
    .admin((env) => env.LUNORA_ADMIN_TOKEN as string)
    // Each organisation's shard registers itself here, so an export finds every shard instead of refusing the sharded tables.
    .shardRegistry((env) => env.SHARD_REGISTRY)
    .adminRevocations((env) => env.ADMIN_REVOCATIONS)
    // Studio's page of MCP usage reads the metric history. It is one durable write per measurement: a tool call (`metrics.toolCalled`), and each
    // scheduled job, whose delay the framework records on the shard it runs on.
    // A sink also turns on tracing of the database and of `ctx.fetch`, which would send a trace header to the websites; neither is wanted here.
    .observability(() => ({ instrumentDatabase: "off", metricHistory: true, traceFetch: false }))
    // Jobs the root schedules for an organisation's shard (`runAfter(..., { shardKey })`) and the crons.
    .scheduler({ namespace: (env) => env.SCHEDULER })
    // The D1 writer behind the `.global()` `saas_organizations` table. Omit it and
    // the shard has no global backend, so every admin list and every slug lookup
    // throws INTERNAL ("requires a globalDb writer") at runtime — with types that
    // compiled fine. `DB` is the binding the `auth` item already declares.
    .global({ d1: (env) => env.DB })
    // better-auth over the same D1: builds the instance, migrates on first
    // request, and serves `/api/auth/*`. Its default resolver carries `userId`
    // only, so `.extend()` below replaces it with the tenant-aware one.
    .auth({ d1: (env) => env.DB, options: authOptions })
    .payment((env) => {
        return {
            adapter: paymentAdapter(env),
            /*
             * The default authorizer admits a reference only when it equals the
             * caller's user id — right for a single-player app, and a FORBIDDEN on
             * every call here, where the reference is the ORGANISATION. The tenant
             * check lives where `ctx.auth` does: the functions in
             * `lunora/payment/index.ts` derive `referenceId` from the caller's
             * verified active organisation and never take it as an argument, and
             * `AuthorizeReference` receives only the id, with no identity to
             * compare it against. So this only refuses a blank reference.
             */
            authorize: (referenceId) => referenceId.trim() !== "",
            entitlements: ENTITLEMENTS,
            /*
             * Failed payments, past-due subscriptions and reconciliation drift
             * arrive here. Route them at your alerting — a dunning failure nobody
             * sees is a cancellation in three weeks' time. The type, provider
             * and tenant only: a `reconcile.error` carries the provider's raw
             * error, which can hold customer details that have no business in
             * Worker logs.
             */
            observability: observePaymentEvent,
        };
    })
    .extend((env) => ({
        // A full export of every shard and the global tables into R2 each night (better-auth's tables are not in it: README, "Backups and restore"). It is the platform's
        // own backup, not the `backup` registry item: that one reads through one shard's `ctx.db` and would back up the root
        // shard only, leaving every organisation's sites and reports out. `backupRetain` only reports, it never deletes: the
        // bucket's own 30-day rule (`BACKUP_RETENTION_DAYS` in `alchemy.run.ts`) removes the old snapshots.
        backupCron: BACKUP_CRON,
        backupRetain: 30,
        backupStore: env.BACKUP_BUCKET,

        /**
         * A caller may enter their own tenant's shard, plus the root shard —
         * which holds the billing tables and serves `saas.me`, so every
         * signed-in user needs it. This decides only where a caller may go,
         * not which function runs there: the tenant functions check
         * `ctx.shardKey` against the organisation, and billing against root. (An unsharded table exists in every shard, so
         * the rate-limit buckets are per organisation: a function running on a
         * tenant's shard counts against that tenant's copy.)
         *
         * Anonymous callers get nothing. The scheduler and queue consumers are
         * exempt from this callback by the runtime (they authenticate first and
         * carry no end-user identity), so an `identity: null` here is always a
         * real anonymous end user.
         *
         * Fan-out is denied by default once this is set, and that is correct for
         * this app: it runs no cross-shard table query. The admin's only
         * cross-tenant read is `saas_organizations`, which is `.global()` and
         * served from D1 — a different path entirely. Add `authorizeFanOut` if
         * you introduce one, and think hard about who may trigger it.
         */
        authorizeShard,

        // An MCP token on `/mcp` first (`lunora/mcp/identity.ts`), then an API key on `/api/v1` (`lunora/api/identity.ts`), then a share link, then the session.
        resolveIdentity: async (request: Request) =>
            (await mcpIdentity(env, request)) ??
            (await apiIdentity(env, request)) ??
            (await shareIdentity(env.BETTER_AUTH_SECRET, request, Date.now())) ??
            resolveIdentity(getAuth(env), request),
    }))
    // `wrangler.jsonc` points `main` HERE rather than at `virtual:lunora/worker`:
    // the composed virtual entry never imports this file, so the tenancy gate
    // above would be dead.
    .httpRouter(http)
    .build();

/**
 * `/mcp` and `/api/v1` resolve their identity before any handler runs: a token or a key costs a lookup or a signature check. The
 * per-address limit therefore sits in front of the whole app (`lunora/lib/address-limit.ts`): the three count apart, a deployed worker
 * without the binding refuses them, development lets them through. The per-person limit of `/mcp` and the per-key limit of the API
 * (`lunora/api/routes.ts`) apply once the credential is known.
 */
const fetchWithMcpLimit: typeof app.fetch = async (request, rawEnv, context) => {
    const refused = await limitByAddress(request, rawEnv as LimitEnv);

    if (refused !== undefined) {
        return refused;
    }

    const redirect = redirectOf(request);

    if (redirect !== undefined) {
        return redirect;
    }

    // A client that asks for Markdown gets the page's twin or its HTML, not a 406 (`lunora/lib/page-accept.ts`).
    const page = pageRequest(request);
    const response = await app.fetch(page.request, rawEnv, context);

    return page.varies ? variesByAccept(response) : response;
};

export const ShardDO = app.ShardDO;
// Records revoked named admin tokens where a restore of the shard cannot rewind them.
export { AdminRevocationDO } from "./_generated/adminRevocations.js";
export { SchedulerDO } from "./_generated/scheduler.js";
export { ShardRegistryDO } from "./_generated/shardRegistry.js";
// The engine's Container class, which wrangler needs exported by the Worker, and the entrypoint that carries the container's outbound traffic.
export * from "./_generated/containers.js";
export default { ...app, fetch: fetchWithMcpLimit };
