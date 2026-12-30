import { expectPolicy } from "lunorash/server/rls/testing";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ORGANIZATION_TABLES, policies, rlsInternalQuery, rlsQuery } from "../../lunora/policies/index";
import schema from "../../lunora/schema";
import type { OrganizationTable } from "../../lunora/policies/index";
import { closeWorlds, identityOf, ORG, world } from "../support/rls-organization-world";

/**
 * Row-level security of the 27 tables of one organisation each (stage 2). A policy that is too tight returns EMPTY lists, it does not
 * fail, so this file looks at the rows a caller sees as well as at the answers of the policies:
 *
 *   1. the policies as pure functions, for every kind of caller, table and operation, on the organisation's shard and on one that is not
 *      its own, against a matrix written here from the role model (not read back from the rules);
 *   2. the same rows through a procedure of the shared builders that has NO guard of its own, so only the policy decides;
 *   3. the internal builders with no identity at all (the scheduler, the queue, the anonymous routes);
 *   4. that each table and each write operation has exactly one policy (writes AND, so a second one would narrow the first).
 */

vi.mock("cloudflare:workers", () => ({ env: {} }));

afterEach(closeWorlds);

const OTHER = "org_b";
const A = ORG;

interface Caller {
    /** The role the caller acts as in the organisation of the shard it is let in on, when its name says something else. */
    actsAs?: string;
    claims: Record<string, unknown> | null;
    name: string;
    userId: string | null;
}

const acting = (orgRole: string, extra: Record<string, unknown> = {}, organization = A) => ({ activeOrganizationId: organization, orgId: organization, orgRole, ...extra });

const CALLERS: Caller[] = [
    { claims: acting("owner"), name: "owner", userId: "u_owner" },
    { claims: acting("admin"), name: "admin", userId: "u_admin" },
    { claims: acting("member"), name: "member", userId: "u_member" },
    { claims: acting("viewer"), name: "viewer", userId: "u_viewer" },
    { claims: acting("client"), name: "client", userId: "c1" },
    { claims: acting("owner", { appRole: "admin" }), name: "platform admin", userId: "u_platform" },
    { claims: acting("member", { apiClient: "key:k1", apiScopes: "read" }), name: "API key (read)", userId: "apikey:k1" },
    { claims: acting("member", { apiClient: "key:k2", apiScopes: "read run" }), name: "API key (read run)", userId: "apikey:k2" },
    { claims: acting("member", { mcpClient: "oauth:c1", mcpScopes: "lanthari:read" }), name: "MCP (read)", userId: "u_mcp" },
    { claims: acting("member", { mcpClient: "oauth:c2", mcpScopes: "lanthari:read lanthari:write" }), name: "MCP (read write)", userId: "u_mcp_w" },
    // A scope claim that is present but empty grants nothing, as in `authorise`: it must not read as "no scopes, so unrestricted".
    { claims: acting("owner", { mcpClient: "oauth:c3", mcpScopes: "" }), name: "MCP of an owner, empty scopes", userId: "u_mcp_e" },
    { claims: acting("owner", { apiClient: "key:k3", apiScopes: "" }), name: "API key of an owner, empty scopes", userId: "apikey:k3" },
    { claims: acting("share"), name: "share", userId: "share:run_1" },
    { actsAs: "owner", claims: acting("owner", {}, OTHER), name: "owner of another organisation", userId: "u_other" },
    { actsAs: "client", claims: acting("client", {}, OTHER), name: "client of another organisation", userId: "c_other" },
    { claims: null, name: "anonymous", userId: null },
    { claims: null, name: "system", userId: null },
];

const names = (...groups: string[][]): string[] => [...new Set(groups.flat())];

// What each action admits, written from the role model (`lib/permissions.ts`): READ roles read, OPERATE roles operate, MANAGE roles manage; an MCP
// client and an API key reach only the actions their scopes name (`MCP_READ_ACTIONS`, `MCP_WRITE_ACTIONS`, `API_READ_ACTIONS`, `API_RUN_ACTIONS`).
const PEOPLE = ["owner", "admin", "member", "viewer", "platform admin"];
/** Reads of sites, runs and findings: every role and every token that has a read scope. */
const READ = names(PEOPLE, ["API key (read)", "API key (read run)", "MCP (read)", "MCP (read write)"]);
const TRIAGE = ["owner", "admin", "member", "platform admin", "MCP (read write)"];
const START = [...TRIAGE, "API key (read run)"];
const OPERATE_PEOPLE = ["owner", "admin", "member", "platform admin"];
const MANAGE = ["owner", "admin", "platform admin"];
/** The contract: an owner only. */
const OWNER = ["owner", "platform admin"];
/**
 * Anyone acting as staff in the organisation, a token included, whatever its scopes (the kit's `requireOrganization`). The `members` and `managers` grants
 * do not narrow by the scopes of a token, as the three `saas` functions they guard do not, and the `acting` grant on `org_settings` and `sites` is wider than a
 * token's scopes: a token reaches them only through functions whose `requireAction` applies its scopes first, and no token reaches the `saas` functions
 * (the fixed lists `MCP_READ_ACTIONS`, `MCP_WRITE_ACTIONS`, `API_READ_ACTIONS`, `API_RUN_ACTIONS`). Known, and unreachable today.
 */
const STAFF = names(PEOPLE, ["API key (read)", "API key (read run)", "MCP (read)", "MCP (read write)", "MCP of an owner, empty scopes", "API key of an owner, empty scopes"]);
const ACTING = names(STAFF, ["client", "share"]);
const OWNERS = ["owner", "admin", "platform admin", "MCP of an owner, empty scopes", "API key of an owner, empty scopes"];

type Operation = "delete" | "insert" | "read" | "update";
const OPERATIONS: Operation[] = ["read", "insert", "update", "delete"];

const EXPECTED: Record<OrganizationTable, Partial<Record<Operation, string[]>>> = {
    alert_channels: { delete: MANAGE, read: MANAGE, update: MANAGE },
    check_allowance: { delete: START, insert: START, read: READ, update: START },
    client_contacts: { delete: MANAGE, read: [...MANAGE, "client"] },
    client_invites: { delete: MANAGE, insert: MANAGE, read: MANAGE, update: MANAGE },
    client_reports: {},
    clients: { delete: MANAGE, insert: MANAGE, read: READ, update: MANAGE },
    finding_states: { delete: TRIAGE, insert: TRIAGE, read: [...READ, "client"], update: TRIAGE },
    legal_texts: { read: READ },
    manual_checks: { insert: TRIAGE, read: READ, update: TRIAGE },
    org_settings: { insert: MANAGE, read: ACTING, update: MANAGE },
    page_changes: { read: READ },
    page_facts: { read: READ },
    report_opt_outs: {},
    run_reports: { read: [...READ, "client", "share"] },
    runs: { insert: START, read: [...READ, "client", "share"], update: START },
    saas_activity: { insert: STAFF, read: STAFF, update: MANAGE },
    saas_projects: { insert: OWNERS, read: STAFF, update: OWNERS },
    site_a11y_pages: { read: READ },
    site_check_headers: { delete: MANAGE, read: MANAGE },
    site_inventory: { read: READ },
    site_links: {},
    site_logins: { delete: MANAGE, read: MANAGE },
    site_pages: { delete: MANAGE, insert: MANAGE, read: READ },
    sites: { delete: MANAGE, insert: MANAGE, read: ACTING, update: MANAGE },
    statement_answers: { insert: OPERATE_PEOPLE, read: OPERATE_PEOPLE, update: OPERATE_PEOPLE },
    terms_acceptances: { read: OWNER },
    terms_answers: { insert: OWNER, read: OWNER, update: OWNER },
};

/** The expected answer for `caller` on a shard: callers of another organisation, and anyone on a shard that is not their organisation's, get nothing. */
const mayDo = (caller: Caller, table: OrganizationTable, operation: Operation, shard: string): boolean => {
    const own = caller.claims !== null && caller.claims["activeOrganizationId"] === shard;

    return own && (EXPECTED[table][operation] ?? []).includes(caller.actsAs ?? caller.name);
};

/** A row of `table` as the caller would see it: a contact row names its person, and a run is the one run the share link `share:run_1` names. */
const rowOf = (table: OrganizationTable, userId: string | null): Record<string, unknown> => ({ organizationId: A, ...(table === "client_contacts" ? { userId } : {}), ...(table === "runs" ? { _id: "run_1" } : {}) });

describe("the policy matrix: every caller, table and operation", () => {
    for (const shard of [A, OTHER, "org_c"]) {
        for (const caller of CALLERS) {
            const asCaller = expectPolicy(policies.tenant, { ctx: { shardKey: shard } }).as({ identity: caller.claims, userId: caller.userId });

            for (const table of ORGANIZATION_TABLES) {
                it(`${caller.name} on the shard of ${shard === A ? "its organisation" : shard}: ${table}`, () => {
                    for (const operation of OPERATIONS) {
                        // A client reads its own contact rows, and no one else's.
                        const row = rowOf(table, caller.userId);

                        expect(asCaller.can(operation, table, row, operation === "update" ? row : undefined), `${operation} ${JSON.stringify(row)}`).toBe(mayDo(caller, table, operation, shard));
                    }
                });
            }
        }
    }

    it("a client reads no other person's contact rows", () => {
        const asClient = expectPolicy(policies.tenant, { ctx: { shardKey: A } }).as({ identity: acting("client"), userId: "c1" });

        expect(asClient.can("read", "client_contacts", { organizationId: A, userId: "c1" })).toBe(true);
        expect(asClient.can("read", "client_contacts", { organizationId: A, userId: "c2" })).toBe(false);
    });

    it("a share link reads the one run it names, on any shard that is its organisation's, and no other run", () => {
        const asShare = expectPolicy(policies.tenant, { ctx: { shardKey: A } }).as({ identity: acting("share"), userId: "share:run_1" });

        expect(asShare.can("read", "runs", { organizationId: A, _id: "run_1" })).toBe(true);
        expect(asShare.can("read", "runs", { organizationId: A, _id: "run_2" })).toBe(false);
        // The reports are the whole shard's: a carried finding reads the report of an earlier run.
        expect(asShare.can("read", "run_reports", { organizationId: A, runId: "run_2" })).toBe(true);
    });

    it("a token behind the owner of an organisation reaches only what its scopes name", () => {
        const mcp = expectPolicy(policies.tenant, { ctx: { shardKey: A } }).as({ identity: acting("owner", { mcpClient: "oauth:c", mcpScopes: "lanthari:read" }), userId: "u_o" });

        expect(mcp.can("read", "runs", rowOf("runs", "u_o"))).toBe(true);
        expect(mcp.can("read", "alert_channels", rowOf("alert_channels", "u_o"))).toBe(false);
        expect(mcp.can("insert", "runs", rowOf("runs", "u_o"))).toBe(false);
        expect(mcp.can("insert", "finding_states", rowOf("finding_states", "u_o"))).toBe(false);
    });

    it("the system policies grant every operation on every table to a caller with no identity, and the tenant policies grant it nothing", () => {
        const system = expectPolicy(policies.system, { ctx: { shardKey: A } }).as(null);
        const anonymous = expectPolicy(policies.tenant, { ctx: { shardKey: A } }).as(null);

        for (const table of ORGANIZATION_TABLES) {
            for (const operation of OPERATIONS) {
                expect(system.can(operation, table, rowOf(table, null), rowOf(table, null)), `${table} ${operation}`).toBe(true);
                expect(anonymous.can(operation, table, rowOf(table, null), rowOf(table, null)), `${table} ${operation}`).toBe(false);
            }
        }
    });
});

describe("the shape of the lists", () => {
    it("names exactly the tables the schema shards by organisation (extensions included), the ten shared ones aside", () => {
        const tables = (schema as unknown as { tables: Record<string, { shardMode?: { field?: string; kind?: string } }> }).tables;
        const sharded = Object.entries(tables)
            .filter(([, table]) => table.shardMode?.kind === "shardBy" && table.shardMode.field === "organizationId")
            .map(([name]) => name);

        expect(sharded.length).toBeGreaterThan(0);
        expect([...ORGANIZATION_TABLES].sort()).toEqual(sharded.sort());
    });

    it("has exactly one policy for each table and operation: writes AND, so a second policy would narrow the first", () => {
        const keys = policies.tenant.map((policy) => `${policy.table}.${policy.on}`);

        expect(new Set(keys).size).toBe(keys.length);
    });

    it("grants the system every operation of every table, once", () => {
        const keys = policies.system.map((policy) => `${policy.table}.${policy.on}`);

        expect(new Set(keys).size).toBe(keys.length);

        for (const table of ORGANIZATION_TABLES) {
            expect(OPERATIONS.every((operation) => keys.includes(`${table}.${operation}`)), table).toBe(true);
        }
    });

    it("denies the three tables that no public function reaches to every public caller, so only the system reaches them", () => {
        for (const table of ["client_reports", "report_opt_outs", "site_links"] as const) {
            expect(EXPECTED[table], table).toEqual({});

            for (const caller of CALLERS) {
                const asCaller = expectPolicy(policies.tenant, { ctx: { shardKey: A } }).as({ identity: caller.claims, userId: caller.userId });

                for (const operation of OPERATIONS) {
                    expect(asCaller.can(operation, table, rowOf(table, caller.userId), rowOf(table, caller.userId)), `${caller.name} ${table} ${operation}`).toBe(false);
                }
            }
        }
    });
});

const reading = (table: string) => async ({ ctx }: { ctx: { db: unknown } }): Promise<Record<string, unknown>[]> => (ctx.db as { query: (name: string) => { collect: () => Promise<Record<string, unknown>[]> } }).query(table).collect();

const READABLE = ORGANIZATION_TABLES.filter((table) => Object.keys(EXPECTED[table]).includes("read"));
const guardless = Object.fromEntries(READABLE.map((table) => [table, rlsQuery.query(reading(table))]));
const system = Object.fromEntries(ORGANIZATION_TABLES.map((table) => [table, rlsInternalQuery.query(reading(table))]));

describe("the rows a caller sees through the shared builders, with no guard of the function's own", () => {
    const named = ["owner", "admin", "member", "viewer", "client", "share", "API key (read)", "MCP (read)", "MCP (read write)", "platform admin"];

    for (const caller of CALLERS.filter((candidate) => named.includes(candidate.name))) {
        it(`${caller.name} sees exactly its rows`, async () => {
            const w = await world();

            const identity = caller.name === "share" ? identityOf("share", w) : { ...caller.claims, userId: caller.userId };
            const as = w.t.withIdentity(identity as never);

            for (const table of READABLE) {
                const rows = (await as.query(guardless[table]! as never, {} as never)) as Record<string, unknown>[];
                const total = (await w.t.run(async (ctx) => (await (ctx.db as never as { query: (name: string) => { collect: () => Promise<unknown[]> } }).query(table).collect()).length)) as number;
                const expected = EXPECTED[table].read!.includes(caller.name);

                if (table === "runs" && caller.name === "share") {
                    // Its own run, and not the other one.
                    expect(rows.map((row) => String(row["_id"])), table).toEqual([w.runA]);
                } else if (table === "client_contacts" && caller.name === "client") {
                    // Its own rows, and not the other client's.
                    expect(rows.map((row) => row["userId"]), table).toEqual(["c1"]);
                } else {
                    expect(rows.length, `${table}: ${caller.name}`).toBe(expected ? total : 0);
                }
            }
        });
    }

    it("a second client reads only its own contact row, and a share link sees one run and every report of its organisation", async () => {
        const w = await world();

        const asB = w.t.withIdentity(identityOf("clientB", w));
        const contacts = (await asB.query(guardless["client_contacts"]! as never, {} as never)) as Record<string, unknown>[];

        expect(contacts.map((row) => row["userId"])).toEqual(["c2"]);

        const share = w.t.withIdentity(identityOf("share", w));
        const seenRuns = (await share.query(guardless["runs"]! as never, {} as never)) as Record<string, unknown>[];
        const seenReports = (await share.query(guardless["run_reports"]! as never, {} as never)) as Record<string, unknown>[];

        expect(seenRuns.map((row) => String(row["_id"]))).toEqual([w.runA]);
        expect(seenReports).toHaveLength(2);
    });

    it("the system sees every row of every table through the internal builders, with no identity at all", async () => {
        const w = await world();

        for (const table of ORGANIZATION_TABLES) {
            const rows = (await w.t.run((ctx) => ctx.runQuery(system[table]! as never, {} as never))) as unknown[];
            const total = (await w.t.run(async (ctx) => (await (ctx.db as never as { query: (name: string) => { collect: () => Promise<unknown[]> } }).query(table).collect()).length)) as number;

            expect(total, `the world has a row in ${table}`).toBeGreaterThan(0);
            expect(rows.length, table).toBe(total);
        }
    });
});
