/**
 * The policies of the PUBLIC functions that reach the tables of one organisation each (stage 2), compiled from `ORGANIZATION_GRANTS`.
 *
 * The tenant boundary of these tables is the shard, so there is no `organizationId` filter here: every row on the shard is the
 * organisation's own. What a policy can add is the caller. Every rule names the shard the call runs on, and each is the UNION of the actions of
 * the functions that touch the table (`grants.ts`), so the guard of a function stays the precise check and the policy is the second net on the rows.
 *
 * A policy that filters returns EMPTY lists, it does not fail, and a table whose plan row is hidden shows the Free plan. So:
 *
 *   - `org_settings` and `sites` are open to anyone acting in this shard's organisation (staff, a token, a client, a share link): every
 *     plan check reads `org_settings` through `orgPlan`, which answers Free for a missing row;
 *   - a share link reads the one row of `runs` its pseudo user names (`share:<runId>`), and `run_reports` as a whole: `reportWithCarried` reads the
 *     report of the EARLIER run a finding was carried over from (`lib/carried.ts`), which a filter on one run would silently drop. Only reports are
 *     read that way: no read of `runs` follows a link to another run;
 *   - the one row filter is `client_contacts` for a client (its own rows): every client read of it names the person (`clientSees`,
 *     `clients.sites`). A client's rows on `sites` and the other tables are not restricted by a relation to its contacts: `.relations(...)`
 *     on `sites` works through the facade and `get`, but `query().withIndex(...)`, which every site read here uses, would return an empty list
 *     (see `tests/unit/rls-relations.test.ts`). The per-site test stays in `requireClientSite`.
 *
 * An operation with no grant is refused to a public function. `client_reports`, `report_opt_outs` and `site_links` have no
 * public function: they are denied to every public caller, and only the system's policies reach them.
 */
import { definePolicy } from "#lunora/_generated/server.js";

import { actingIn, clientIn, managerIn, mayIn, shareIn, sharedRunOf, staffIn } from "./caller.js";
import type { PolicyAuth, PolicyCtx } from "./caller.js";
import { ORGANIZATION_GRANTS } from "./grants.js";
import type { Grant } from "./grants.js";
import { OPERATIONS, ORGANIZATION_TABLES } from "./tables.js";
import type { OrganizationTable } from "./tables.js";

type Args = { auth: PolicyAuth; ctx: PolicyCtx };

/** What a grant says: whether the caller may, or (a read only) the rows of the table it may see. */
type Answer = boolean | Record<string, unknown>;

const answer = (grant: Grant, { auth, ctx }: Args): Answer => {
    if (typeof grant === "object") {
        return mayIn(auth, ctx, grant.actions);
    }

    switch (grant) {
        case "acting": {
            return actingIn(auth, ctx);
        }
        case "client": {
            return clientIn(auth, ctx);
        }
        case "deny": {
            return false;
        }
        case "managers": {
            return managerIn(auth, ctx);
        }
        case "members": {
            return staffIn(auth, ctx);
        }
        case "ownContacts": {
            return clientIn(auth, ctx) && { userId: auth.userId as string };
        }
        case "share": {
            return shareIn(auth, ctx);
        }
        case "shareRun": {
            return shareIn(auth, ctx) && { _id: sharedRunOf(auth) };
        }
    }
};

/** The grants OR-ed: `true` wins over a filter, a filter over nothing. */
const when =
    (grants: readonly Grant[]) =>
    (args: Args): Answer => {
        let filter: Record<string, unknown> | undefined;

        for (const grant of grants) {
            const given = answer(grant, args);

            if (given === true) {
                return true;
            }

            if (given !== false) {
                filter = given;
            }
        }

        return filter ?? false;
    };

/** One policy for each operation a table has a grant for, and none for the others. */
export const organizationPolicies = ORGANIZATION_TABLES.flatMap((table) =>
    OPERATIONS.flatMap((on) => {
        const grants = ORGANIZATION_GRANTS[table][on];

        return grants === undefined ? [] : [definePolicy<OrganizationTable, PolicyCtx>({ on, table, when: when(grants) as never })];
    }),
);
