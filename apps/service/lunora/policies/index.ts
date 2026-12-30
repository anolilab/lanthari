/**
 * Row-level security for the functions that reach the tables several organisations share (stage 1), the tables of one organisation each (stage 2) and the
 * root tables no organisation owns (stage 3).
 *
 * A function takes its policies by its builder instead of a `.use(rls(...))` line of its own:
 *
 *   - `rlsQuery`, `rlsMutation`: the public functions, under {@link tenantPolicies} (what their guards say, on the rows);
 *   - `rlsInternalQuery`, `rlsInternalMutation`: the internal ones, under {@link systemPolicies} (everything, see there).
 *
 * The builders are `query`, `mutation`, `internalQuery` and `internalMutation` of `_generated/server.ts` with the step already in the
 * chain, so `.input(...)`, `.use(rateLimit(...))` and the terminal read as they did. The step comes first: the rate limit and the handler
 * reach the policy-wrapped `ctx.db`, and a table with no policy in the step is refused (see below).
 *
 * The schema is `.rls("required")` (stage 3): a function that touches a protected table without a step that has a policy for the operation is refused
 * with `RLS_REQUIRED`, before any policy runs, so a forgotten step fails closed. A policy that DENIES a read filters rows instead (an empty list, no error),
 * and several callers swallow errors (`countSafely`, the snapshot store, the range cap), so `tests/unit/authz.test.ts` and `tests/unit/rls-stage-three-*.test.ts`
 * are what read the rows. The one table opted out is `ratelimit_buckets` (`.public()`, `lunora/ratelimit/schema.ts`).
 */
import { definePolicies, rls } from "lunorash/server";

import { internalMutation, internalQuery, mutation, query } from "#lunora/_generated/server.js";

import type { PolicyCtx } from "./caller.js";
import { systemPolicies } from "./system.js";
import { tenantPolicies } from "./tenant.js";

export { ORGANIZATION_TABLES, ROOT_TABLES, SHARED_TABLES } from "./system.js";
export type { OrganizationTable, RootTable, SharedTable } from "./system.js";
export { ORGANIZATION_GRANTS } from "./grants.js";

/** The two policy lists, for the tests that evaluate them without a procedure. */
export const policies = { system: definePolicies<PolicyCtx>(systemPolicies), tenant: definePolicies<PolicyCtx>(tenantPolicies) };

const tenant = rls<PolicyCtx>(policies.tenant);
const system = rls<PolicyCtx>(policies.system);

export const rlsQuery = query.use(tenant);
export const rlsMutation = mutation.use(tenant);
export const rlsInternalQuery = internalQuery.use(system);
export const rlsInternalMutation = internalMutation.use(system);
