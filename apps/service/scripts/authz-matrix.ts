/** Writes `docs/authz-matrix.md` from `lunora/lib/permissions.ts`: one row per action, one column per role. */
import { writeFileSync } from "node:fs";

import { ORGANIZATION_GRANTS } from "../lunora/policies/grants";
import type { Grant } from "../lunora/policies/grants";
import { ORGANIZATION_TABLES, ROOT_TABLES, SHARED_TABLES } from "../lunora/policies/tables";
import { API_ROUTES, CLIENT_PROCEDURES, CLIENTS_MANAGE_PROCEDURES, MAX_CONTACT_CAP_PER_CLIENT, MAX_CONTACT_CAP_PER_ORGANIZATION, MAX_CONTACTS_PER_CLIENT, MAX_CONTACTS_PER_ORGANIZATION, PERMISSIONS, ROLES, TEAM_PERMISSIONS } from "../lunora/lib/permissions";

const GRANT_WORDS: Record<Exclude<Grant, { actions: readonly string[] }>, string> = {
    acting: "anyone acting in the organisation (staff, token, client, share link)",
    client: "a client",
    deny: "nobody",
    managers: "owner, admin",
    members: "staff in any role",
    ownContacts: "a client, its own contact rows only",
    share: "a share link",
    shareRun: "a share link, the one run it names",
};

const grantsText = (grants: readonly Grant[] | undefined): string => (grants === undefined ? "–" : grants.map((grant) => (typeof grant === "object" ? grant.actions.map((action) => `\`${action}\``).join(", ") : GRANT_WORDS[grant])).join("; "));

export const matrix = (): string => {
    const rows = Object.entries(PERMISSIONS).map(([action, roles]) => `| \`${action}\` | ${ROLES.map((role) => ((roles as readonly string[]).includes(role) ? "yes" : "–")).join(" | ")} |`);

    const team = Object.entries(TEAM_PERMISSIONS).map(([action, roles]) => `| \`${action}\` | ${ROLES.map((role) => ((roles as readonly string[]).includes(role) ? "yes" : "–")).join(" | ")} |`);
    const teamNote =
        "Members and invitations are better-auth's, enforced by its organization plugin and the roles in `lunora/lib/org-roles.ts` (`tests/unit/team.test.ts` keeps this table equal to them). On top of the table: only an owner may touch an owner or make one, and the last owner can neither leave, be removed nor be demoted.";

    const apiRows = API_ROUTES.map((route) => `| \`${route.method} ${route.path}\` | \`${route.scope}\` | \`${route.action}\` | ${ROLES.filter((role) => (PERMISSIONS[route.action] as readonly string[]).includes(role)).join(", ")} |`);
    const apiNote =
        "An organisation's API key (`/api/v1`, `lunora/api/routes.ts`) is no person: its identity has the role `member`, narrowed to the actions of its scope (`API_READ_ACTIONS` and `API_RUN_ACTIONS` in `lunora/lib/permissions.ts`), so it reaches nothing else, and only its own organisation's shard. The CSV of a run (`Accept: text/csv`) also needs `runs.export`, which a `read` key holds. The API is part of the Pro and Agency plans (`PlanLimits.api`): a key of an organisation below Pro answers 402 and a Free organisation cannot make one. Owners and admins make and revoke keys (`api.keys`). `tests/unit/api-routes.test.ts` fails when a route is missing here or in the router.";

    const clientNote = `A client (the \`client\` role, an agency's customer) holds no action above: the column is empty by design, and \`can\` refuses a role string that names \`client\` whatever else it holds. A client sees only the websites of the clients they are a contact of (\`client_contacts\`, derived from each website's \`clientId\`), read only, through the procedures below and no others. Every other procedure of the app refuses a client, including the MCP server (no grant, no token), the HTTP API keys, alert channels, triage, settings, team, billing, tokens, admin, referrals, the statement draft, the dashboard feed, presence and the observations across sites; better-auth's organisation routes that list members or invitations are refused too (\`CLIENT_ORGANIZATION_PATHS\` in \`lunora/auth/index.ts\`). Contacts are part of the Agency plan, free of seats, by default at most ${String(MAX_CONTACTS_PER_CLIENT)} per client and ${String(MAX_CONTACTS_PER_ORGANIZATION)} per organisation, pending invitations counted; only a platform admin can raise (or lower) the two caps for one organisation (\`contact_caps.adminSet\`, at most ${String(MAX_CONTACT_CAP_PER_CLIENT)} and ${String(MAX_CONTACT_CAP_PER_ORGANIZATION)}), an organisation's owner cannot. \`tests/unit/authz.test.ts\` and \`tests/integration/client-access-live.test.ts\` fail when a procedure outside this list lets a client in.`;
    const clientRows = CLIENT_PROCEDURES.map((procedure) => `| \`${procedure}\` |`);
    const manageRows = CLIENTS_MANAGE_PROCEDURES.map((procedure) => `| \`${procedure}\` | \`clients.manage\` |`);
    const manageNote = "Clients are records of their own (plan 034). These procedures ask the action first, so only an owner or an admin reaches them; none is on the allow-list above. Setting or changing a website's client (`sites.create` and `sites.update` with `clientId`) asks `clients.manage` as well as the site's own action. `tests/unit/authz.test.ts` checks each row against its source.";

    const rlsNote = `Row-level security is a second net under the guards above, not a replacement: each public function still asks its own action first (\`requireAction\`, \`tests/unit/authz.test.ts\`). Every function that reaches one of the ${String(SHARED_TABLES.length)} tables several organisations share (referrals, trials, payments, contact caps, the organisations' projection, presence), one of the ${String(ROOT_TABLES.length)} root tables no organisation owns (the free check's counters and snapshots, the daily metrics, the checkout and seat holds, the host tables of the trial and referral rules, the payment store's tables; their functions are internal, and the one public read, \`metrics.daily\`, is the platform admin's) or one of the ${String(ORGANIZATION_TABLES.length)} tables below takes its policies from the shared builders in \`lunora/policies\` (\`rlsQuery\`, \`rlsMutation\` for public functions; \`rlsInternalQuery\`, \`rlsInternalMutation\` for internal ones, which grant everything because a scheduler job, the queue and an anonymous route carry no identity). The schema is \`.rls("required")\`: a function without such a step that touches one of these tables is refused with \`RLS_REQUIRED\` (a read no step has a read policy for, a write no step has any policy for), not served. The only table opted out is the rate limiter's \`ratelimit_buckets\` (\`.public()\`). \`tests/unit/authz.test.ts\` fails for a procedure that has no step of its builder and for a table that is neither under a policy nor \`.public()\`.\n\nThe tables below belong to one organisation each; their shard is the tenant, so every grant also requires the caller's active organisation to be the one the call runs on. A grant that names actions is the union of the actions of the functions that touch the table, so it is wider than any one function's guard. \`org_settings\` and \`sites\` are open to everyone acting in the organisation because every plan check reads \`org_settings\` and a hidden row would read as the Free plan; a share link reads the one \`runs\` row it names and \`run_reports\` as a whole, because the report of a run carries findings from the reports of earlier runs. A client reads only its own rows of \`client_contacts\`. Known gap: the policies do not separate one client from another on \`sites\`, \`runs\`, \`run_reports\` and \`finding_states\` (a client may read them over the shard); a policy-level filter would need a relation to \`client_contacts\`, which fails through \`query().withIndex(...)\`. The guard separates them: every public function a client can pass calls \`requireClientSite\`, \`requireClientAccess\` or \`clientRun\`, and \`tests/unit/authz.test.ts\` fails for one that does not. The \`members\` and \`managers\` grants do not narrow by the scopes of an MCP token or an API key, and the \`acting\` grant is wider than a token's scopes; a token reaches these tables only through functions whose \`requireAction\` applies its scopes first, and none reaches the \`saas\` functions the first two guard. A row filter through a relation was tried and left out: it returns an empty list through \`query().withIndex(...)\` (\`tests/unit/rls-relations.test.ts\`).`;
    const rlsRows = ORGANIZATION_TABLES.map((table) => `| \`${table}\` | ${(["read", "insert", "update", "delete"] as const).map((operation) => grantsText(ORGANIZATION_GRANTS[table][operation])).join(" | ")} |`);

    const shotsNote =
        "A picture of the element a finding names (plan 035, part B) is a clipped image of a customer's page and can show personal data. It is kept in the private R2 bucket `SHOTS_BUCKET` under `<organisation>/<run>/<id>` and has no public address: only these two routes of `lunora/http.ts` serve it, each after a query that builds the key from the verified caller's organisation and run (`runs.shotAccess`, `runs.sharedShotAccess`), never from the request. Answers are `cache-control: private, no-store`. A client, an MCP token, an API key and a request without a session get none; `tests/unit/finding-shots.test.ts` covers each.";
    const shotsRows = [
        "| `GET /report-shots/{runId}/{id}` | a signed-in member of the run's organisation | `runs.shots`, owner, admin, member, viewer |",
        "| `GET /shared-report/{token}/shots/{id}` | the share token in the path, for the run it names only, while the plan has share links | none: the token |",
    ];

    return `# Permission matrix\n\nGenerated from \`lunora/lib/permissions.ts\` by \`pnpm authz:matrix\`; \`tests/unit/authz.test.ts\` fails when this file is stale.\n\n| Action | ${ROLES.join(" | ")} |\n| --- | ${ROLES.map(() => "---").join(" | ")} |\n${rows.join("\n")}\n\n## Team\n\n${teamNote}\n\n| Action | ${ROLES.join(" | ")} |\n| --- | ${ROLES.map(() => "---").join(" | ")} |\n${team.join("\n")}\n\n## Client view\n\n${clientNote}\n\n| Procedure a client may call |\n| --- |\n${clientRows.join("\n")}\n\n## Client records and contacts\n\n${manageNote}\n\n| Procedure | Action |\n| --- | --- |\n${manageRows.join("\n")}\n\n## HTTP API\n\n${apiNote}\n\n| Route | Key scope | Action | Roles that hold the action |\n| --- | --- | --- | --- |\n${apiRows.join("\n")}\n\n## Row-level security of the per-organisation tables\n\n${rlsNote}\n\n| Table | Read | Insert | Update | Delete |\n| --- | --- | --- | --- | --- |\n${rlsRows.join("\n")}\n\n## Pictures of findings\n\n${shotsNote}\n\n| Route | Who | Guard |\n| --- | --- | --- |\n${shotsRows.join("\n")}\n`;
};

if (process.argv[1]?.endsWith("authz-matrix.ts")) {
    writeFileSync("docs/authz-matrix.md", matrix());
}
