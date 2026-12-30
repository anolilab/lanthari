/**
 * Who may do what to each table of one organisation (stage 2), as plain data: `organization.ts` compiles it into policies, and the generator of
 * `docs/authz-matrix.md` prints it. No `_generated` import, so a script can read it.
 *
 * A grant is one of:
 *
 *   - `{ actions }`: staff of the organisation of this shard who may run at least one of the actions (the role matrix, then the scopes of an MCP
 *     token or an API key): `requireAction`'s test;
 *   - `"acting"`: anyone acting in the organisation of this shard, staff, token, client or share link;
 *   - `"members"`: any person or token acting as staff there, whatever the role (the kit's `requireOrganization`);
 *   - `"managers"`: an owner or an admin there (the kit's `requireWriter`);
 *   - `"client"`: a client of the agency, by a web session;
 *   - `"ownContacts"`: a client, restricted to the contact rows that name them;
 *   - `"share"`: a share link's pseudo user, over the whole shard of its organisation;
 *   - `"shareRun"`: a share link's pseudo user, restricted to the one run it names (the row whose `_id` is that run);
 *   - `"deny"`: nobody, for a table no public function reaches.
 *
 * The grants of an operation are OR-ed; an operation with none is refused to a public function. Writes AND across policies, so each operation has one
 * policy and the union sits inside it. Each list is the UNION of the actions of the functions that touch the table, so it is never narrower than any one
 * function and is coarser than a single `requireAction`: the function's guard stays the precise check.
 */
import type { Action } from "../lib/permissions.js";

import type { Operation, OrganizationTable } from "./tables.js";

export type Grant = "acting" | "client" | "deny" | "managers" | "members" | "ownContacts" | "share" | "shareRun" | { actions: readonly Action[] };

const staff = (...actions: Action[]): Grant => ({ actions });

// `sites.remove` appears in the insert grants of `clients`, `org_settings`, `runs` and `saas_activity` for `dev.seedDemo` and `dev.ageRuns`, which ask it (development
// only). No production effect: owners and admins hold it already and no token scope includes it.
//
// The `members` and `managers` grants do not narrow by the scopes of an MCP token or an API key, as the three `saas` functions they guard do not
// (`overview`, `createProject`, `archiveProject`); a token reaches only the fixed lists of functions that name `requireAction`. The `acting` grant on `org_settings`
// and `sites` is wider than any token's scopes by design: a token reads them only through functions whose `requireAction` applies the scopes first. Known, and
// unreachable today.

export const ORGANIZATION_GRANTS: Record<OrganizationTable, Partial<Record<Operation, readonly Grant[]>>> = {
    alert_channels: {
        delete: [staff("alerts.manage", "sites.remove")],
        read: [staff("alerts.manage", "sites.remove")],
        update: [staff("alerts.manage")],
    },
    check_allowance: {
        delete: [staff("runs.start")],
        insert: [staff("runs.start")],
        read: [staff("runs.read", "runs.start")],
        update: [staff("runs.start")],
    },
    client_contacts: {
        delete: [staff("clients.manage")],
        read: [staff("clients.manage"), "ownContacts"],
    },
    client_invites: {
        delete: [staff("clients.manage")],
        insert: [staff("clients.manage")],
        read: [staff("clients.manage")],
        update: [staff("clients.manage")],
    },
    client_reports: { delete: ["deny"], insert: ["deny"], read: ["deny"], update: ["deny"] },
    clients: {
        delete: [staff("clients.manage")],
        insert: [staff("clients.manage", "sites.remove")],
        read: [staff("clients.manage", "findings.read", "runs.export", "sites.create", "sites.read", "sites.remove", "sites.update")],
        update: [staff("clients.manage")],
    },
    finding_states: {
        delete: [staff("findings.triage")],
        insert: [staff("findings.triage")],
        read: [staff("findings.read", "findings.triage", "runs.export", "statement.draft"), "client"],
        update: [staff("findings.triage")],
    },
    legal_texts: { read: [staff("sites.read")] },
    manual_checks: {
        insert: [staff("findings.triage")],
        read: [staff("findings.read", "findings.triage", "statement.draft")],
        update: [staff("findings.triage")],
    },
    org_settings: {
        insert: [staff("sites.remove")],
        read: ["acting"],
        update: [staff("report.branding", "sites.create", "sites.remove")],
    },
    page_changes: { read: [staff("sites.read")] },
    page_facts: { read: [staff("sites.read")] },
    report_opt_outs: { delete: ["deny"], insert: ["deny"], read: ["deny"], update: ["deny"] },
    run_reports: {
        // Whole-shard for a share link: `reportWithCarried` reads the report of the EARLIER run a carried finding came from (`lib/carried.ts`), and a filter on one
        // run would silently drop those findings.
        read: [staff("findings.triage", "runs.export", "runs.read", "statement.draft"), "client", "share"],
    },
    runs: {
        insert: [staff("runs.start", "sites.remove")],
        read: [staff("activity.read", "findings.read", "findings.triage", "runs.export", "runs.read", "runs.shots", "runs.start", "sites.remove", "statement.draft"), "client", "shareRun"],
        update: [staff("runs.start", "sites.remove")],
    },
    saas_activity: {
        insert: ["members"],
        read: ["members"],
        update: [staff("sites.remove")],
    },
    saas_projects: {
        insert: ["managers"],
        read: ["members"],
        update: ["managers"],
    },
    site_a11y_pages: { read: [staff("sites.read")] },
    site_check_headers: {
        delete: [staff("sites.remove")],
        read: [staff("sites.remove")],
    },
    site_inventory: { read: [staff("sites.read")] },
    site_links: { delete: ["deny"], insert: ["deny"], read: ["deny"], update: ["deny"] },
    site_logins: {
        delete: [staff("logins.manage", "sites.create", "sites.remove")],
        read: [staff("logins.manage", "sites.create", "sites.remove")],
    },
    site_pages: {
        delete: [staff("pages.manage", "sites.remove")],
        insert: [staff("pages.manage", "sites.remove")],
        read: [staff("pages.manage", "sites.read", "sites.remove")],
    },
    sites: {
        delete: [staff("sites.remove")],
        insert: [staff("sites.create", "sites.remove")],
        read: ["acting"],
        update: [staff("clients.manage", "sites.create", "sites.pause", "sites.remove", "sites.update", "verification.check")],
    },
    statement_answers: {
        insert: [staff("statement.draft")],
        read: [staff("statement.draft")],
        update: [staff("statement.draft")],
    },
    terms_acceptances: { delete: ["deny"], insert: ["deny"], read: [staff("terms.accept")], update: ["deny"] },
    terms_answers: { insert: [staff("terms.accept")], read: [staff("terms.accept")], update: [staff("terms.accept")] },
};
