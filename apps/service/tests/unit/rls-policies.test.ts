import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { LunoraError } from "@lunora/errors";
import { lunoraTest } from "@lunora/testing";
import { expectPolicy } from "lunorash/server/rls/testing";
import { afterEach, describe, expect, it, vi } from "vitest";

import { internalMutation, internalQuery, query, v } from "#lunora/_generated/server.js";
import * as payment from "../../lunora/payment/index";
import { policies, rlsInternalQuery, rlsQuery, SHARED_TABLES } from "../../lunora/policies/index";
import type { SharedTable } from "../../lunora/policies/index";
import * as presence from "../../lunora/presence/index";
import * as privacy from "../../lunora/privacy";
import * as referrals from "../../lunora/referrals";
import schema from "../../lunora/schema";
import * as saas from "../../lunora/saas/index";
import * as trials from "../../lunora/trials";
import { STAGE_ONE } from "../support/rls-stage-one";

/**
 * Row-level security of the ten tables that hold several organisations' rows (stage 1). A policy that is too tight returns EMPTY lists,
 * it does not fail, so everything here looks at the rows a caller sees, not only at the errors it gets:
 *
 *   1. the policies as pure functions, for every kind of caller, table and operation;
 *   2. the same rows through a procedure of the shared builders that has NO guard of its own, so only the policy decides;
 *   3. the public functions that no other suite calls: a happy path, and what another organisation does not see;
 *   4. the internal functions with no identity at all (webhooks, scheduler jobs, erasure), and with a person's.
 */

vi.mock("cloudflare:workers", () => ({ env: {} }));

const ROOT = "__root__";
const FUTURE = Date.now() + 30 * 24 * 60 * 60 * 1000;
const A = "org_a";
const B = "org_b";
const KEY = { DATA_ENCRYPTION_KEY: "k".repeat(40), REFERRALS_ENABLED: "1" };

interface Caller {
    /** Whether the caller is the platform admin (on the root shard). */
    admin?: boolean;
    claims: Record<string, unknown> | null;
    /** An owner or admin of the organisation: reads its referral code and payout details. */
    manage?: boolean;
    name: string;
    /** Acting in an organisation, a client included: `saas.me`. */
    signedIn?: boolean;
    /** Staff of the organisation, in any role, a token included: its subscriptions. */
    staff?: boolean;
    /** Reaches its organisation's presence rooms. */
    tenant?: boolean;
    userId: string | null;
}

const acting = (orgRole: string, extra: Record<string, unknown> = {}) => ({ activeOrganizationId: A, orgId: A, orgRole, ...extra });
const staffOf = (name: string, userId: string, orgRole: string, extra: Record<string, unknown> = {}, manage = false): Caller => ({
    claims: acting(orgRole, extra),
    manage,
    name,
    signedIn: true,
    staff: true,
    tenant: true,
    userId,
});

const CALLERS: Caller[] = [
    staffOf("owner", "u_owner", "owner", {}, true),
    staffOf("admin", "u_admin", "admin", {}, true),
    staffOf("member", "u_member", "member"),
    staffOf("viewer", "u_viewer", "viewer"),
    { claims: acting("client"), name: "client", signedIn: true, userId: "u_client" },
    { ...staffOf("platform admin", "u_platform", "owner", { appRole: "admin" }, true), admin: true },
    staffOf("API key", "apikey:k1", "member", { apiClient: "key:k1", apiScopes: "read" }),
    staffOf("MCP", "u_mcp", "member", { mcpClient: "oauth:c1", mcpScopes: "lanthari:read" }),
    // An owner behind a token: the token's scopes narrow what the role allows (`requireAction`), and so do the policies.
    staffOf("MCP of an owner", "u_mcp_owner", "owner", { mcpClient: "oauth:c2", mcpScopes: "lanthari:read" }),
    staffOf("API key of an owner", "apikey:k2", "owner", { apiClient: "key:k2", apiScopes: "read run" }),
    // A scope claim that is present but empty grants nothing, as in `authorise`; it must not read as "no scopes, so unrestricted".
    staffOf("MCP of an owner, empty scopes", "u_mcp_empty", "owner", { mcpClient: "oauth:c3", mcpScopes: "" }),
    staffOf("API key of an owner, empty scopes", "apikey:k3", "owner", { apiClient: "key:k3", apiScopes: "" }),
    { claims: acting("share"), name: "share", userId: "share:run_1" },
    { claims: null, name: "anonymous", userId: null },
    { claims: null, name: "system", userId: null },
];

type Operation = "delete" | "insert" | "read" | "update";
const OPERATIONS: Operation[] = ["read", "insert", "update", "delete"];

/** The field of a row that names the organisation the row belongs to, as the function that reads the table keys it. */
const OWNER_FIELD: Record<SharedTable, string> = {
    contact_caps: "organizationId",
    payment_subscriptions: "referenceId",
    payout_details: "organizationId",
    presence_present: "tenantId",
    referral_codes: "organizationId",
    referral_commissions: "referrerId",
    referral_payouts: "referrerId",
    referrals: "referrerId",
    saas_organizations: "organizationId",
    trials: "organizationId",
};

const ADMIN_ONLY: ReadonlySet<SharedTable> = new Set(["contact_caps", "referral_commissions", "referral_payouts", "trials"]);

/** What the platform admin may do to each table: what the admin functions do to it, and no more. */
const ADMIN_OPERATIONS: Record<SharedTable, Operation[]> = {
    contact_caps: ["read", "insert", "update"],
    payment_subscriptions: ["read"],
    payout_details: ["read"],
    presence_present: [],
    referral_codes: ["read", "update"],
    referral_commissions: ["read", "insert", "update"],
    referral_payouts: ["read", "insert"],
    referrals: ["read", "update"],
    saas_organizations: ["read"],
    trials: ["read", "update"],
};

/** The expected answer, written from what the public functions' guards say, for a row of `organization` on `shard`. */
const mayRead = (caller: Caller, table: SharedTable, organization: string, shard: string): boolean => {
    // The organisations' projection is a global table: its admin reads are not tied to the root shard.
    if (table === "saas_organizations" && caller.admin === true) {
        return true;
    }

    if (table !== "presence_present" && caller.admin === true && shard === ROOT) {
        return true;
    }

    if (ADMIN_ONLY.has(table)) {
        return false;
    }

    const own = organization === A;

    switch (table) {
        case "payment_subscriptions": {
            return caller.staff === true && own;
        }
        case "payout_details":
        case "referral_codes":
        case "referrals": {
            return caller.manage === true && own;
        }
        case "presence_present": {
            return caller.tenant === true && own;
        }
        case "saas_organizations": {
            return caller.signedIn === true && own;
        }
        default: {
            return false;
        }
    }
};

const mayWrite = (caller: Caller, table: SharedTable, operation: Operation, shard: string): boolean => {
    if (table === "presence_present") {
        return caller.tenant === true;
    }

    return caller.admin === true && shard === ROOT && ADMIN_OPERATIONS[table].includes(operation);
};

/** A row of `table` that belongs to `organization`. */
const rowOf = (table: SharedTable, organization: string): Record<string, unknown> => ({
    ...(table === "referrals" ? { organizationId: `${organization}_child` } : {}),
    ...(table === "presence_present" ? { lastSeen: 1, roomId: "room", sessionId: `s_${organization}` } : {}),
    [OWNER_FIELD[table]]: organization,
});

describe("the policy matrix: every caller, table and operation", () => {
    for (const shard of [ROOT, A]) {
        for (const caller of CALLERS) {
            const { userId } = caller;
            const asCaller = expectPolicy(policies.tenant, { ctx: { shardKey: shard } }).as({ identity: caller.claims, userId });

            for (const table of SHARED_TABLES) {
                it(`${caller.name} on ${shard === ROOT ? "the root shard" : "a tenant's shard"}: ${table}`, () => {
                    for (const organization of [A, B]) {
                        expect(asCaller.can("read", table, rowOf(table, organization)), `reads a row of ${organization}`).toBe(mayRead(caller, table, organization, shard));
                    }

                    for (const operation of OPERATIONS.filter((candidate) => candidate !== "read")) {
                        // A write is checked against the row it changes: the caller's own organisation's.
                        expect(asCaller.can(operation, table, rowOf(table, A), operation === "update" ? rowOf(table, A) : undefined), operation).toBe(mayWrite(caller, table, operation, shard));
                    }
                });
            }
        }
    }

    it("the platform admin writes nothing to another organisation's presence rooms, and nobody writes a row into another tenant", () => {
        const admin = CALLERS.find((caller) => caller.admin === true)!;
        const asAdmin = expectPolicy(policies.tenant, { ctx: { shardKey: ROOT } }).as({ identity: admin.claims, userId: admin.userId });

        expect(asAdmin.can("insert", "presence_present", rowOf("presence_present", B))).toBe(false);
        expect(asAdmin.can("update", "presence_present", rowOf("presence_present", B), rowOf("presence_present", A))).toBe(false);
        expect(asAdmin.can("update", "presence_present", rowOf("presence_present", A), rowOf("presence_present", B))).toBe(false);
    });

    it("the system policies grant every operation on every table to a caller with no identity, and the tenant policies grant it nothing", () => {
        const system = expectPolicy(policies.system, { ctx: { shardKey: ROOT } }).as(null);
        const anonymous = expectPolicy(policies.tenant, { ctx: { shardKey: ROOT } }).as(null);

        for (const table of SHARED_TABLES) {
            for (const operation of OPERATIONS) {
                expect(system.can(operation, table, rowOf(table, B), rowOf(table, B)), `${table} ${operation}`).toBe(true);
                expect(anonymous.can(operation, table, rowOf(table, B), rowOf(table, B)), `${table} ${operation}`).toBe(false);
            }
        }
    });

    it("lists exactly the ten tables of this stage", () => {
        expect([...SHARED_TABLES].sort()).toEqual([
            "contact_caps",
            "payment_subscriptions",
            "payout_details",
            "presence_present",
            "referral_codes",
            "referral_commissions",
            "referral_payouts",
            "referrals",
            "saas_organizations",
            "trials",
        ]);
        // The lists carry the tables of stage 2 after these ten (`tests/unit/rls-organization-policies.test.ts` pins them).
        const shared = new Set<string>(SHARED_TABLES);

        expect(new Set(policies.tenant.map((policy) => policy.table).filter((table) => shared.has(table)))).toEqual(shared);
        expect(new Set(policies.system.map((policy) => policy.table).filter((table) => shared.has(table)))).toEqual(shared);
    });
});

let opened: { close: () => void }[] = [];

const root = (shardKey = ROOT) => {
    const t = lunoraTest(schema, { env: KEY, shardKey });

    opened.push(t);

    return t;
};

type Harness = ReturnType<typeof root>;

afterEach(() => {
    for (const t of opened) {
        t.close();
    }

    opened = [];
});

/** Two organisations' rows in each table, written through the trusted writer. */
const seed = async (t: Harness): Promise<void> => {
    await t.run(async (ctx) => {
        for (const organization of [A, B]) {
            await ctx.db.insert("contact_caps", { organizationId: organization, perClient: null, perOrganization: null, updatedAt: 1 });
            await ctx.db.insert("trials", { endsAt: FUTURE, locale: "de", organizationId: organization, startsAt: 1, updatedAt: 1, userId: `u_${organization}` });
            await ctx.db.insert("referral_codes", { code: `code_${organization}`, createdAt: 1, earnedMinor: 0, organizationId: organization, paidMinor: 0 });
            await ctx.db.insert("referrals", { code: "x", createdAt: 1, organizationId: `${organization}_child`, referrerId: organization });
            await ctx.db.insert("referral_commissions", {
                amountMinor: 1,
                at: 1,
                createdAt: 1,
                currency: "EUR",
                eventKey: `e_${organization}`,
                kind: "paid",
                month: "2026-12",
                referredId: `${organization}_child`,
                referrerId: organization,
            });
            await ctx.db.insert("referral_payouts", { adminId: "a", amountMinor: 1, createdAt: 1, paidAt: 1, reference: "r", referrerId: organization });
            await ctx.db.insert("payout_details", { organizationId: organization, sealed: "s", updatedAt: 1 });
            await ctx.db.insert("payment_subscriptions", {
                cancelAtPeriodEnd: false,
                createdAt: 1,
                priceId: "price_x",
                provider: "creem",
                providerSubscriptionId: `sub_${organization}`,
                quantity: 1,
                referenceId: organization,
                state: "active",
                updatedAt: 1,
            } as never);
            await ctx.db.insert("presence_present", { lastSeen: 1, roomId: "room", sessionId: `s_${organization}`, tenantId: organization } as never);
        }
    });
};

const reading = (table: string) => async ({ ctx }: { ctx: { db: unknown } }): Promise<Record<string, unknown>[]> =>
    (ctx.db as { query: (name: string) => { collect: () => Promise<Record<string, unknown>[]> } }).query(table).collect();

const LOCAL_TABLES = SHARED_TABLES.filter((table) => table !== "saas_organizations");
const guardless = Object.fromEntries(LOCAL_TABLES.map((table) => [table, rlsQuery.query(reading(table))]));
const system = Object.fromEntries(LOCAL_TABLES.map((table) => [table, rlsInternalQuery.query(reading(table))]));

const identityOf = (caller: Caller) => (caller.claims === null || caller.userId === null ? undefined : { ...caller.claims, userId: caller.userId });

describe("the rows a caller sees through the shared builders, with no guard of the function's own", () => {
    for (const shard of [ROOT, A]) {
        for (const caller of CALLERS.filter((candidate) => candidate.name !== "system")) {
            it(`${caller.name} on ${shard === ROOT ? "the root shard" : "a tenant's shard"} sees exactly its rows`, async () => {
                const t = root(shard);

                await seed(t);

                const identity = identityOf(caller);
                const as = identity === undefined ? t : t.withIdentity(identity);

                for (const table of LOCAL_TABLES) {
                    const rows = (await as.query(guardless[table]! as never, {} as never)) as Record<string, unknown>[];
                    const seen = rows.map((row) => row[OWNER_FIELD[table]]).sort();
                    const expected = [A, B].filter((organization) => mayRead(caller, table, organization, shard)).sort();

                    expect(seen, table).toEqual(expected);
                }
            });
        }
    }

    it("the system sees every row of every table through the internal builders, with no identity at all", async () => {
        const t = root();

        await seed(t);

        for (const table of LOCAL_TABLES) {
            const rows = (await t.run((ctx) => ctx.runQuery(system[table]! as never, {} as never))) as Record<string, unknown>[];

            expect(rows.map((row) => row[OWNER_FIELD[table]]).sort(), table).toEqual([A, B]);
        }
    });

    it("an anonymous call to a tenant builder sees nothing: the system's grant is not one of the public builders'", async () => {
        const t = root();

        await seed(t);

        for (const table of LOCAL_TABLES) {
            expect(await t.run((ctx) => ctx.runQuery(guardless[table]! as never, {} as never)), table).toEqual([]);
        }
    });

    it("writes: only the platform admin writes the admin's tables, and a person's write into a table with no write policy is refused", async () => {
        const t = root();
        const writing = rlsQuery.query(async ({ ctx }) => {
            await (ctx.db as unknown as { insert: (name: string, row: unknown) => Promise<unknown> }).insert("referral_payouts", { adminId: "a", amountMinor: 1, createdAt: 1, paidAt: 1, reference: "r", referrerId: A });

            return true;
        });

        for (const caller of CALLERS.filter((candidate) => candidate.signedIn === true || candidate.userId === null)) {
            const identity = identityOf(caller);
            const as = identity === undefined ? t : t.withIdentity(identity);
            const outcome = as.query(writing as never, {} as never);

            if (mayWrite(caller, "referral_payouts", "insert", ROOT)) {
                await expect(outcome, caller.name).resolves.toBe(true);
            } else {
                await expect(outcome, caller.name).rejects.toMatchObject({ code: "FORBIDDEN" });
            }
        }
    });
});

describe("a keyed read (withIndex) after the policy's filter: the policy still decides, whatever key the function asks for", () => {
    // The policy step hands the function a reader that already carries the policy's `filter`, and the function then calls `.withIndex(...)`.
    // In the shard engine's query builder (`@lunora/shard-engine`, `filter(_)` and `withIndex(_, _)` of the table reader) both only record state on
    // the one builder, so the order does not matter; these reads prove it against the real builder, with the key naming ANOTHER organisation.
    const KEYED: Record<string, [string, string]> = {
        payment_subscriptions: ["by_reference", "referenceId"],
        payout_details: ["byOrg", "organizationId"],
        presence_present: ["byTenantRoomSession", "tenantId"],
        referral_codes: ["byOrg", "organizationId"],
        referrals: ["byReferrer", "referrerId"],
    };
    const keyedProbe = (table: string, organization: string) =>
        rlsQuery.query(async ({ ctx }) => {
            const [index, field] = KEYED[table]!;

            return (ctx.db as unknown as { query: (name: string) => { withIndex: (name: string, range: (q: { eq: (field: string, value: string) => unknown }) => unknown) => { collect: () => Promise<Record<string, unknown>[]> } } })
                .query(table)
                .withIndex(index, (q) => q.eq(field, organization))
                .collect();
        });

    for (const table of Object.keys(KEYED)) {
        it(`${table}: an organisation's owner asking for another's key sees nothing, for its own sees its row, the admin sees either`, async () => {
            const t = root();

            await seed(t);

            const ask = (who: Caller, organization: string) => asCaller(t, who).query(keyedProbe(table, organization) as never, {} as never) as Promise<unknown[]>;
            const owner = caller("owner");

            expect(await ask(owner, B)).toEqual([]);
            expect(await ask(owner, A)).toHaveLength(mayRead(owner, table as SharedTable, A, ROOT) ? 1 : 0);
            expect(await ask(caller("viewer"), B)).toEqual([]);

            const admin = caller("platform admin");

            expect(await ask(admin, B)).toHaveLength(mayRead(admin, table as SharedTable, B, ROOT) ? 1 : 0);
        });
    }
});

/* ---- The global table, which the harness has no D1 for: a stand-in that applies the `where` and the policies' `baseWhere` like the real reader. ---- */

interface Organization {
    _id: string;
    name: string;
    organizationId: string;
    plan: string;
    seats: number;
    slug: string;
    status: string;
    updatedAt: number;
}

const matches = (row: Record<string, unknown>, where: Record<string, unknown> | undefined): boolean => {
    if (where === undefined) {
        return true;
    }

    return Object.entries(where).every(([field, wanted]) => {
        if (field === "AND") {
            return (wanted as Record<string, unknown>[]).every((branch) => matches(row, branch));
        }

        if (field === "OR") {
            return (wanted as Record<string, unknown>[]).some((branch) => matches(row, branch));
        }

        if (wanted !== null && typeof wanted === "object") {
            const operators = wanted as { in?: unknown[]; ne?: unknown };

            return (operators.in === undefined || operators.in.includes(row[field])) && (operators.ne === undefined || row[field] !== operators.ne);
        }

        return row[field] === wanted;
    });
};

const organization = (id: string, overrides: Partial<Organization> = {}): Organization => ({
    _id: `row_${id}`,
    name: `Name ${id}`,
    organizationId: id,
    plan: "pro",
    seats: 3,
    slug: id,
    status: "active",
    updatedAt: 1,
    ...overrides,
});

interface Target {
    handler: (ctx: unknown, args: unknown) => Promise<unknown>;
}

/** Runs a public query on the stand-in table: the target's own chain (policies included) with the reads of the table answered from `rows`. */
const onProjection = (rows: Organization[], target: unknown, args: unknown = {}) => {
    const select = (options: { baseWhere?: Record<string, unknown>; where?: Record<string, unknown> }) => rows.filter((row) => matches(row, options.where) && matches(row, options.baseWhere));
    const named = {
        // As D1's `count` does: a count under a policy's filter is refused (`COUNT_RLS_UNSUPPORTED`), so a function that counts this table works for
        // the platform admin (no filter) and throws for anyone else. No function does that today; this is what makes the first one fail its test.
        count: async (name: string, options: { restrictsCounts?: boolean }) => {
            if (options.restrictsCounts === true) {
                throw new LunoraError("COUNT_RLS_UNSUPPORTED", `count() is not supported on "${name}" inside an RLS-restricted context`);
            }

            return select(options as never).length;
        },
        findFirst: async (_name: string, options: never) => select(options)[0] ?? null,
        findMany: async (_name: string, options: never) => ({ continueCursor: null, isDone: true, page: select(options) }),
        groupBy: async (_name: string, options: { by: string[]; agg: { field?: string; op: string }; baseWhere?: Record<string, unknown> }) => {
            const groups = new Map<string, { key: Record<string, unknown>; value: number }>();

            for (const row of select(options as never)) {
                const key = Object.fromEntries(options.by.map((field) => [field, (row as unknown as Record<string, unknown>)[field]]));
                const id = JSON.stringify(key);
                const found = groups.get(id) ?? { key, value: 0 };

                found.value += options.agg.op === "sum" ? row.seats : 1;
                groups.set(id, found);
            }

            return [...groups.values()];
        },
    };

    return query.input({ input: v.optional(v.any()) }).query(({ args: { input }, ctx }) => {
        // Enumerable: the policy step builds its own context from the own enumerable properties of this one.
        // A facade-shaped entry, so the policy step binds the table's facade to its own writer, which answers from the named methods.
        const facade = { findMany: named.findMany, withSearchIndex: () => undefined };
        // Under `.rls("required")` the writer of `ctx.db` is guarded, and the target's step finds the unguarded one under a symbol the spread of an object drops: this stand-in keeps the guarded
        // methods (a table the target's step does not cover is still refused) and hangs an unguarded copy, with the projection's stand-in, under that symbol for the tables it does cover.
        const guarded = ctx.db as unknown as Record<symbol, object | undefined>;
        const db = Object.defineProperty({ ...guarded, ...named, saas_organizations: facade }, Symbol.for("lunora.ctxdb.rls-unwrap"), { value: { ...(guarded[Symbol.for("lunora.ctxdb.rls-unwrap")] ?? guarded), ...named, saas_organizations: facade } });

        return (target as Target).handler(Object.create(ctx, { db: { enumerable: true, value: db } }), input ?? args);
    });
};

const asCaller = (t: Harness, caller: Caller) => {
    const identity = identityOf(caller);

    return identity === undefined ? t : t.withIdentity(identity);
};

const caller = (name: string) => CALLERS.find((candidate) => candidate.name === name)!;
const rowsOfProjection = [organization(A), organization(B, { name: "Other", seats: 9 }), organization("org_gone", { name: "", status: "deleted" })];

describe("saas_organizations, the global table", () => {
    it("is read through the shared builder: each organisation sees its own row, the platform admin all of them, a share link and anonymous nobody's", async () => {
        const probe = rlsQuery.query(async ({ ctx }) => (ctx.db as unknown as { saas_organizations: { findMany: (options: object) => Promise<{ page: Organization[] }> } }).saas_organizations.findMany({}));

        for (const who of CALLERS.filter((candidate) => candidate.name !== "system")) {
            const t = root();
            const { page } = (await asCaller(t, who).query(onProjection(rowsOfProjection, probe) as never, {} as never)) as { page: Organization[] };

            expect(page.map((row) => row.organizationId).sort(), who.name).toEqual(rowsOfProjection.map((row) => row.organizationId).filter((id) => mayRead(who, "saas_organizations", id, ROOT)).sort());
        }
    });

    it("saas.me tells an organisation's owner, and a client, their own organisation and not another's; a share link and a visitor are told nothing", async () => {
        const t = root();
        const me = (who: Caller) => asCaller(t, who).query(onProjection(rowsOfProjection, saas.me) as never, {} as never) as Promise<{ organizationId?: string; seats?: number } | null>;

        expect(await me(caller("owner"))).toMatchObject({ organizationId: A, seats: 3 });
        expect(await me(caller("viewer"))).toMatchObject({ organizationId: A, seats: 3 });
        // A client is told who they are, and not the size of the team.
        expect(await me(caller("client"))).toMatchObject({ organizationId: A });
        expect(((await me(caller("client"))) as { seats?: number }).seats).toBeUndefined();
        expect(await me(caller("share"))).toBeNull();
        expect(await me(caller("anonymous"))).toBeNull();

        // Another organisation's person is told that organisation's seats: the rows are not mixed up.
        const other = { claims: { activeOrganizationId: B, orgId: B, orgRole: "owner" }, name: "other owner", signedIn: true, userId: "u_other" } satisfies Caller;

        expect(await me(other)).toMatchObject({ organizationId: B, seats: 9 });
    });

    it("the platform admin's lists (listOrganizations, organizationTotals, adminNames) read it all; an organisation's owner is refused, and the admin on a tenant's shard too", async () => {
        const list = (who: Caller, shard = ROOT) =>
            asCaller(root(shard), who).query(onProjection(rowsOfProjection, saas.listOrganizations, { paginationOpts: { cursor: null, numItems: 10 } }) as never, {} as never) as Promise<{ page: Organization[] }>;
        const totals = (who: Caller, shard = ROOT) => asCaller(root(shard), who).query(onProjection(rowsOfProjection, saas.organizationTotals, {}) as never, {} as never);
        const names = (who: Caller, shard = ROOT) =>
            asCaller(root(shard), who).query(onProjection(rowsOfProjection, referrals.adminNames, { organizationIds: [A, B, "org_gone"] }) as never, {} as never);

        expect((await list(caller("platform admin"))).page.map((row) => row.organizationId).sort()).toEqual([A, B]);
        expect(await totals(caller("platform admin"))).toEqual({ organizations: 2, seats: 12 });
        expect(await names(caller("platform admin"))).toEqual({ [A]: `Name ${A}`, [B]: "Other" });

        for (const call of [list, totals, names]) {
            await expect(call(caller("owner"))).rejects.toMatchObject({ code: "FORBIDDEN" });
            await expect(call(caller("anonymous"))).rejects.toMatchObject({ code: "UNAUTHORIZED" });
        }

        // The projection is global, so the two lists of `saas` have always answered the admin on a tenant's shard too (`adminNames` is root-only).
        expect((await list(caller("platform admin"), A)).page).toHaveLength(2);
        await expect(names(caller("platform admin"), A)).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("a count of the projection works for the platform admin and is refused for everyone else, as on D1", async () => {
        const counting = rlsQuery.query(async ({ ctx }) => (ctx.db as unknown as { saas_organizations: { count: (where: object) => Promise<number> } }).saas_organizations.count({}));
        const count = (who: Caller) => asCaller(root(), who).query(onProjection(rowsOfProjection, counting) as never, {} as never);

        expect(await count(caller("platform admin"))).toBe(3);
        await expect(count(caller("owner"))).rejects.toMatchObject({ code: "COUNT_RLS_UNSUPPORTED" });
        await expect(count(caller("client"))).rejects.toMatchObject({ code: "COUNT_RLS_UNSUPPORTED" });
    });

    it("the internal syncs of the projection run with no identity and still find their row", async () => {
        const t = root();
        const rows = [organization(A, { plan: "free" })] as (Organization & { planAsOf?: number })[];
        const patches: Record<string, unknown>[] = [];
        const probe = internalMutation.input({ asOf: v.number() }).mutation(async ({ args, ctx }) => {
            expect(ctx.auth.userId).toBeNull();

            const reader = { findFirst: async (options: never) => rows.filter((row) => matches(row as never, (options as { where?: never }).where))[0] ?? null };
            const db = {
                ...ctx.db,
                ...reader,
                get: async (_name: string, id: string) => rows.find((row) => row._id === id) ?? null,
                patch: async (_name: string, _id: string, patch: Record<string, unknown>) => void patches.push(patch),
                saas_organizations: reader,
            };

            return (saas.syncOrganizationPlan as unknown as Target).handler(Object.create(ctx, { db: { enumerable: true, value: db } }), { asOf: args.asOf, organizationId: A, plan: "pro" });
        });

        await t.run((ctx) => ctx.runMutation(probe, { asOf: 5 }));

        expect(patches).toEqual([expect.objectContaining({ plan: "pro", planAsOf: 5 })]);
    });
});

/* ---- The public functions no other suite calls ---- */

const subscription = (referenceId: string, providerSubscriptionId: string) => ({
    cancelAtPeriodEnd: false,
    createdAt: 1,
    priceId: "price_x",
    provider: "creem",
    providerSubscriptionId,
    quantity: 1,
    referenceId,
    state: "past_due",
    updatedAt: 1,
});

describe("payment.mySubscriptions, adminSubscriptions and adminPastDueSubscriptions", () => {
    const withBilling = async () => {
        const t = root();

        await t.run(async (ctx) => {
            await ctx.db.insert("payment_subscriptions", subscription(A, "sub_a") as never);
            await ctx.db.insert("payment_subscriptions", subscription(B, "sub_b") as never);
        });

        return t;
    };
    const mine = (t: Harness, who: Caller) => asCaller(t, who).query(payment.mySubscriptions as never, {} as never) as Promise<{ providerSubscriptionId: string }[]>;

    it("an organisation's staff reads its own subscriptions and never another's", async () => {
        const t = await withBilling();

        for (const who of ["owner", "admin", "member", "viewer"]) {
            expect((await mine(t, caller(who))).map((row) => row.providerSubscriptionId), who).toEqual(["sub_a"]);
        }

        const other = { claims: { activeOrganizationId: B, orgId: B, orgRole: "owner" }, name: "other", signedIn: true, staff: true, userId: "u_other" } satisfies Caller;

        expect((await mine(t, other)).map((row) => row.providerSubscriptionId)).toEqual(["sub_b"]);
    });

    it("a share link's pseudo user is refused by the subscription read and by the check, which it used to reach as a member of the organisation it names", async () => {
        const t = await withBilling();
        const share = caller("share");

        await expect(mine(t, share)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
        await expect(asCaller(t, share).action(payment.check as never, {} as never)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
        await expect(asCaller(t, share).action(payment.portal as never, {} as never)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
        await expect(asCaller(t, share).action(payment.checkout as never, { priceId: "x" } as never)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    });

    it("a client and a visitor are refused; the shard decides where it runs", async () => {
        const t = await withBilling();

        await expect(mine(t, caller("client"))).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(mine(t, caller("anonymous"))).rejects.toMatchObject({ code: "UNAUTHORIZED" });
        await expect(mine(root(A), caller("owner"))).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("the platform admin lists every organisation's subscriptions, an organisation's owner nobody's, and the admin on a tenant's shard none", async () => {
        const t = await withBilling();
        const page = { paginationOpts: { cursor: null, endCursor: null, numItems: 10 } };
        const list = (who: Caller, shard = t) => onProjection(rowsOfProjection, payment.adminSubscriptions, page) && asCaller(shard, who).query(onProjection(rowsOfProjection, payment.adminSubscriptions, page) as never, {} as never);
        const dunning = (who: Caller, shard = t) => asCaller(shard, who).query(onProjection(rowsOfProjection, payment.adminPastDueSubscriptions, {}) as never, {} as never);

        const listed = (await list(caller("platform admin"))) as { page: { providerSubscriptionId: string; organization?: { organizationId: string } }[] };
        const late = (await dunning(caller("platform admin"))) as { rows: { providerSubscriptionId: string }[] };

        expect(listed.page.map((row) => row.providerSubscriptionId).sort()).toEqual(["sub_a", "sub_b"]);
        expect(listed.page.map((row) => row.organization?.organizationId).sort()).toEqual([A, B]);
        expect(late.rows.map((row) => row.providerSubscriptionId).sort()).toEqual(["sub_a", "sub_b"]);

        for (const call of [list, dunning]) {
            await expect(call(caller("owner"))).rejects.toMatchObject({ code: "FORBIDDEN" });
            await expect(call(caller("anonymous"))).rejects.toMatchObject({ code: "UNAUTHORIZED" });
            await expect(call(caller("platform admin"), root(A))).rejects.toMatchObject({ code: "FORBIDDEN" });
        }
    });
});

describe("presence: the only tenant-facing writes of this stage", () => {
    const owner = (organizationId: string, userId = `u_${organizationId}`) => ({ activeOrganizationId: organizationId, orgId: organizationId, orgRole: "owner", userId });
    const beat = (t: Harness, organizationId: string, sessionId = "tab_1", roomId = "room") => t.withIdentity(owner(organizationId)).mutation(presence.heartbeat, { roomId, sessionId });
    const here = (t: Harness, organizationId: string, roomId = "room") => t.withIdentity(owner(organizationId)).query(presence.listPresent, { roomId });

    it("a heartbeat joins the caller's tenant's room, and another organisation's room of the same name is another room", async () => {
        const t = root();

        await beat(t, A);
        await beat(t, B, "tab_9");

        expect((await here(t, A)).map((member) => member.sessionId)).toEqual(["tab_1"]);
        expect((await here(t, B)).map((member) => member.sessionId)).toEqual(["tab_9"]);

        const rows = (await t.run((ctx) => ctx.db.query("presence_present").collect())) as { tenantId: string }[];

        expect(rows.map((row) => row.tenantId).sort()).toEqual([A, B]);
    });

    it("a second heartbeat of the same session replaces its row, and leave removes it, for its owner only", async () => {
        const t = root();

        await beat(t, A);
        await beat(t, A);
        expect(await here(t, A)).toHaveLength(1);

        // Another organisation naming the same session id and room reaches nothing of A's.
        expect(await t.withIdentity(owner(B, "u_other")).mutation(presence.leave, { roomId: "room", sessionId: "tab_1" })).toEqual({ left: false });
        expect(await here(t, A)).toHaveLength(1);

        expect(await t.withIdentity(owner(A)).mutation(presence.leave, { roomId: "room", sessionId: "tab_1" })).toEqual({ left: true });
        expect(await here(t, A)).toHaveLength(0);
    });

    it("a client is refused, and the platform admin sees no more of the rooms than the organisation it acts in", async () => {
        const t = root();

        await beat(t, B, "tab_9");

        await expect(t.withIdentity({ activeOrganizationId: A, orgId: A, orgRole: "client", userId: "c1" }).query(presence.listPresent, { roomId: "room" })).rejects.toMatchObject({ code: "FORBIDDEN" });
        expect(await t.withIdentity({ ...owner(A, "u_platform"), appRole: "admin" }).query(presence.listPresent, { roomId: "room" })).toEqual([]);
    });

    it("the sweep is internal: with no identity it removes the expired rows of every tenant", async () => {
        const t = root();

        await beat(t, A);
        await beat(t, B, "tab_9");
        await t.run((ctx) => ctx.db.query("presence_present").collect().then((rows) => Promise.all(rows.map((row) => ctx.db.patch("presence_present", row._id, { lastSeen: 0 } as never)))));

        const probe = internalMutation.mutation(async ({ ctx }) => {
            expect(ctx.auth.userId).toBeNull();

            return (presence.sweep as unknown as Target).handler(ctx, {});
        });

        expect(await t.run((ctx) => ctx.runMutation(probe, {}))).toEqual({ deleted: 2 });
    });
});

describe("referrals.mine: an organisation reads its own referral and no other's", () => {
    it("shows the code, the count and the payout details of the caller's organisation only", async () => {
        const t = root();

        await seed(t);
        await t.run(async (ctx) => {
            const row = await ctx.db.query("referral_codes").withIndex("byOrg", (q) => q.eq("organizationId", A)).first();

            await ctx.db.patch("referral_codes", row!._id, { earnedMinor: 500 });
        });

        const forA = await t.withIdentity({ activeOrganizationId: A, orgId: A, orgRole: "owner", userId: "u_a" }).query(referrals.mine, {});
        const forB = await t.withIdentity({ activeOrganizationId: B, orgId: B, orgRole: "admin", userId: "u_b" }).query(referrals.mine, {});

        expect(forA).toMatchObject({ code: `code_${A}`, earnedMinor: 500, hasDetails: true, signedUp: 1 });
        expect(forB).toMatchObject({ code: `code_${B}`, earnedMinor: 0, hasDetails: true, signedUp: 1 });
        await expect(t.withIdentity({ activeOrganizationId: A, orgId: A, orgRole: "member", userId: "u_m" }).query(referrals.mine, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
});

describe("the admin functions refuse an organisation's owner, a visitor, and the platform admin on a tenant's shard", () => {
    const platform = { appRole: "admin", userId: "admin_1" };
    const owner = { activeOrganizationId: A, orgRole: "owner", userId: "u1" };
    const calls: [string, (t: Harness) => Promise<unknown>][] = [
        ["referrals.adminPartners", (t) => t.query(referrals.adminPartners, { month: "2026-12" })],
        ["referrals.adminReview", (t) => t.mutation(referrals.adminReview, { decision: "clear", referredId: B })],
        ["referrals.adminMarkPaid", (t) => t.mutation(referrals.adminMarkPaid, { amountMinor: 2500, organizationId: B, paidAt: 1, reference: "r" })],
        ["referrals.adminBlock", (t) => t.mutation(referrals.adminBlock, { blocked: true, organizationId: B })],
        ["trials.adminTrials", (t) => t.query(trials.adminTrials, { organizationIds: [B] })],
        ["trials.adminEnd", (t) => t.mutation(trials.adminEnd, { organizationId: B })],
        ["trials.adminExtend", (t) => t.mutation(trials.adminExtend, { days: 1, organizationId: B })],
    ];

    it.each(calls)("%s", async (_name, run) => {
        await expect(run(root().withIdentity(owner) as Harness)).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(run(root())).rejects.toMatchObject({ code: "UNAUTHORIZED" });
        await expect(run(root(A).withIdentity(platform) as Harness)).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
});

describe("the internal functions with no identity (a webhook, a scheduler job, the Worker's own client) and with a person's", () => {
    const withIdentity = (t: Harness, as: "nobody" | "owner") => (as === "nobody" ? t : t.withIdentity({ activeOrganizationId: A, orgId: A, orgRole: "owner", userId: "u_owner" }));
    const unidentified = internalQuery.query(({ ctx }) => ctx.auth.userId);

    it("a job of the harness arrives with no user id", async () => {
        expect(await root().run((ctx) => ctx.runQuery(unidentified, {}))).toBeNull();
    });

    for (const as of ["nobody", "owner"] as const) {
        it(`reads and writes the shared tables as ${as}: screenTargets, sealedDetails, exportRows, storeDetails, runningEnd, reminderTarget`, async () => {
            const t = root();

            await seed(t);

            const run = <R>(call: (ctx: never) => Promise<R>) => withIdentity(t, as).run(call as never) as Promise<R>;

            expect(await run((ctx: never) => (ctx as { runQuery: (...args: unknown[]) => Promise<unknown> }).runQuery(referrals.screenTargets, { referrerIds: [A, B] }))).toEqual([
                { referredIds: [`${A}_child`], referrerId: A },
                { referredIds: [`${B}_child`], referrerId: B },
            ]);
            expect(await run((ctx: never) => (ctx as { runQuery: (...args: unknown[]) => Promise<unknown> }).runQuery(referrals.sealedDetails, { organizationId: B }))).toBe("s");

            const exported = (await run((ctx: never) => (ctx as { runQuery: (...args: unknown[]) => Promise<unknown> }).runQuery(referrals.exportRows, { month: "2026-12" }))) as { details: Record<string, string> };

            expect(Object.keys(exported.details).sort()).toEqual([A, B]);

            await run((ctx: never) => (ctx as { runMutation: (...args: unknown[]) => Promise<unknown> }).runMutation(referrals.storeDetails, { organizationId: B, sealed: "new" }));
            expect(await run((ctx: never) => (ctx as { runQuery: (...args: unknown[]) => Promise<unknown> }).runQuery(referrals.sealedDetails, { organizationId: B }))).toBe("new");

            expect(await run((ctx: never) => (ctx as { runQuery: (...args: unknown[]) => Promise<unknown> }).runQuery(trials.runningEnd, { organizationId: A }))).toBe(FUTURE);
            expect(await run((ctx: never) => (ctx as { runQuery: (...args: unknown[]) => Promise<unknown> }).runQuery(trials.reminderTarget, { endsAt: FUTURE, organizationId: A }))).toBeNull();
        });
    }

    it("trials.prune, run by the nightly cron with no identity, deletes an old trial and the hosts it confirmed", async () => {
        const t = root();

        await t.run(async (ctx) => {
            await ctx.db.insert("trials", { endedAt: 1, endedReason: "expired", endsAt: 1, locale: "de", organizationId: A, startsAt: 0, updatedAt: 1, userId: "u1" });
            await ctx.db.insert("trial_hosts", { createdAt: 1, host: "a.example.de", organizationId: A });
        });

        const probe = internalMutation.mutation(async ({ ctx }) => {
            expect(ctx.auth.userId).toBeNull();

            return (trials.prune as unknown as Target).handler(ctx, {});
        });

        expect(await t.run((ctx) => ctx.runMutation(probe, {}))).toEqual({ deleted: 1 });
        expect(await t.run((ctx) => ctx.db.query("trials").collect())).toHaveLength(0);
        expect(await t.run((ctx) => ctx.db.query("trial_hosts").collect())).toHaveLength(0);
    });

    it("the erasure of an organisation, run by the scheduler with no identity, empties the presence rows and the other tables of the shard", async () => {
        const t = root(A);

        await t.run(async (ctx) => {
            await ctx.db.insert("presence_present", { lastSeen: 1, roomId: "room", sessionId: "s", tenantId: A } as never);
            await ctx.db.insert("saas_projects", { createdAt: 1, name: "p", organizationId: A, slug: "p", status: "active" } as never);
        });

        const probe = internalMutation.mutation(async ({ ctx }) => {
            expect(ctx.auth.userId).toBeNull();

            return (privacy.eraseOrganization as unknown as Target).handler(ctx, { organizationId: A });
        });

        expect(await t.run((ctx) => ctx.runMutation(probe, {}))).toMatchObject({ deleted: 2 });
        expect(await t.run((ctx) => ctx.db.query("presence_present").collect())).toHaveLength(0);
    });

    it("a trial starts on the root shard with no identity (the suites of referrals and trials run the bookings and the webhook handlers the same way)", async () => {
        const t = root();

        await t.run((ctx) => ctx.runMutation(trials.start, { locale: "de", organizationId: A, userId: "u1" }));
        expect(await t.run((ctx) => ctx.db.query("trials").collect())).toHaveLength(1);
    });
});

describe("every function of the stage is called by a unit test", () => {
    const sources = readdirSync(__dirname)
        .filter((name) => name.endsWith(".test.ts"))
        .map((name) => readFileSync(join(__dirname, name), "utf8"))
        .join("\n");
    const alias = (file: string): string => ({ "contact-caps": "contactCaps", "payment/index": "payment", "presence/index": "presence", "saas/index": "saas" })[file] ?? file;

    for (const [file, names] of Object.entries(STAGE_ONE)) {
        for (const name of [...names.public, ...names.internal]) {
            it(`${file}.${name}`, () => {
                expect(new RegExp(`\\b${alias(file)}\\.${name}\\b`).test(sources)).toBe(true);
            });
        }
    }
});
