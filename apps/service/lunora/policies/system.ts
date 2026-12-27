/**
 * The policies of the INTERNAL functions that reach the same tables (the ten shared ones, the 26 of one organisation each and the fourteen root ones): allow everything.
 *
 * A policy cannot tell the system's own callers apart. A webhook handler, a scheduler job, a queue consumer, the Worker's
 * `createShardClient` and the anonymous routes of `lunora/http.ts` that call an internal mutation all arrive with no user id and no
 * claims, and a read policy that does not grant them returns zero rows without an error. An internal function is also reached with
 * a person's identity when a public one calls it through `ctx.runQuery`. So the only safe rule for an internal function is to grant
 * every row to every caller, which adds coverage and no restriction: what such a function may do is decided by who can call it
 * (`internal.*` is never on the public API) and by the code itself. Most of them also check the shard they run on (`requireRoot`, or
 * the organisation's own shard); `presence.sweep` and the two syncs of the projection check nothing of the kind.
 *
 * These policies are never attached to a public function: `tenantPolicies` has no grant for a caller without an identity.
 */
import { definePolicy } from "#lunora/_generated/server.js";

import type { PolicyCtx } from "./caller.js";
import { OPERATIONS, ORGANIZATION_TABLES, ROOT_TABLES, SHARED_TABLES } from "./tables.js";
import type { OrganizationTable, RootTable, SharedTable } from "./tables.js";

export { OPERATIONS, ORGANIZATION_TABLES, ROOT_TABLES, SHARED_TABLES } from "./tables.js";
export type { Operation, OrganizationTable, RootTable, SharedTable } from "./tables.js";

const everything = <T extends OrganizationTable | RootTable | SharedTable>(table: T) => OPERATIONS.map((on) => definePolicy<T, PolicyCtx>({ on, table, when: () => true }));

export const systemPolicies = [...SHARED_TABLES, ...ORGANIZATION_TABLES, ...ROOT_TABLES].flatMap((table) => everything(table));
