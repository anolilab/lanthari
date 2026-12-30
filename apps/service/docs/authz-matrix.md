# Permission matrix

Generated from `lunora/lib/permissions.ts` by `pnpm authz:matrix`; `tests/unit/authz.test.ts` fails when this file is stale.

| Action | owner | admin | member | viewer | client |
| --- | --- | --- | --- | --- | --- |
| `sites.read` | yes | yes | yes | yes | – |
| `activity.read` | yes | yes | yes | yes | – |
| `sites.create` | yes | yes | – | – | – |
| `sites.update` | yes | yes | – | – | – |
| `sites.pause` | yes | yes | – | – | – |
| `sites.remove` | yes | yes | – | – | – |
| `pages.manage` | yes | yes | – | – | – |
| `runs.read` | yes | yes | yes | yes | – |
| `runs.shots` | yes | yes | yes | yes | – |
| `runs.start` | yes | yes | yes | – | – |
| `runs.export` | yes | yes | yes | – | – |
| `runs.share` | yes | yes | – | – | – |
| `findings.read` | yes | yes | yes | yes | – |
| `findings.triage` | yes | yes | yes | – | – |
| `statement.draft` | yes | yes | yes | – | – |
| `report.branding` | yes | yes | – | – | – |
| `api.keys` | yes | yes | – | – | – |
| `mcp.tokens` | yes | yes | – | – | – |
| `mcp.tokens.all` | yes | – | – | – | – |
| `verification.check` | yes | yes | – | – | – |
| `alerts.manage` | yes | yes | – | – | – |
| `logins.manage` | yes | yes | – | – | – |
| `checkHeader.manage` | yes | yes | – | – | – |
| `team.activity` | yes | yes | – | – | – |
| `data.export` | yes | yes | – | – | – |
| `clients.manage` | yes | yes | – | – | – |
| `terms.accept` | yes | – | – | – | – |
| `referrals.read` | yes | yes | – | – | – |
| `referrals.payout` | yes | – | – | – | – |

## Team

Members and invitations are better-auth's, enforced by its organization plugin and the roles in `lunora/lib/org-roles.ts` (`tests/unit/team.test.ts` keeps this table equal to them). On top of the table: only an owner may touch an owner or make one, and the last owner can neither leave, be removed nor be demoted.

| Action | owner | admin | member | viewer | client |
| --- | --- | --- | --- | --- | --- |
| `invitation.cancel` | yes | yes | – | – | – |
| `invitation.create` | yes | yes | – | – | – |
| `member.delete` | yes | yes | – | – | – |
| `member.update` | yes | yes | – | – | – |

## Client view

A client (the `client` role, an agency's customer) holds no action above: the column is empty by design, and `can` refuses a role string that names `client` whatever else it holds. A client sees only the websites of the clients they are a contact of (`client_contacts`, derived from each website's `clientId`), read only, through the procedures below and no others. Every other procedure of the app refuses a client, including the MCP server (no grant, no token), the HTTP API keys, alert channels, triage, settings, team, billing, tokens, admin, referrals, the statement draft, the dashboard feed, presence and the observations across sites; better-auth's organisation routes that list members or invitations are refused too (`CLIENT_ORGANIZATION_PATHS` in `lunora/auth/index.ts`). Contacts are part of the Agency plan, free of seats, by default at most 10 per client and 100 per organisation, pending invitations counted; only a platform admin can raise (or lower) the two caps for one organisation (`contact_caps.adminSet`, at most 50 and 500), an organisation's owner cannot. `tests/unit/authz.test.ts` and `tests/integration/client-access-live.test.ts` fail when a procedure outside this list lets a client in.

| Procedure a client may call |
| --- |
| `clients.exportCsv` |
| `clients.findings` |
| `clients.run` |
| `clients.site` |
| `clients.sites` |
| `saas.me` |

## Client records and contacts

Clients are records of their own (plan 034). These procedures ask the action first, so only an owner or an admin reaches them; none is on the allow-list above. Setting or changing a website's client (`sites.create` and `sites.update` with `clientId`) asks `clients.manage` as well as the site's own action. `tests/unit/authz.test.ts` checks each row against its source.

| Procedure | Action |
| --- | --- |
| `client_records.create` | `clients.manage` |
| `client_records.get` | `clients.manage` |
| `client_records.list` | `clients.manage` |
| `client_records.remove` | `clients.manage` |
| `client_records.rename` | `clients.manage` |
| `clients.addContact` | `clients.manage` |
| `clients.cancelInvite` | `clients.manage` |
| `clients.history` | `clients.manage` |
| `clients.invite` | `clients.manage` |
| `clients.overview` | `clients.manage` |
| `clients.removeContact` | `clients.manage` |

## HTTP API

An organisation's API key (`/api/v1`, `lunora/api/routes.ts`) is no person: its identity has the role `member`, narrowed to the actions of its scope (`API_READ_ACTIONS` and `API_RUN_ACTIONS` in `lunora/lib/permissions.ts`), so it reaches nothing else, and only its own organisation's shard. The CSV of a run (`Accept: text/csv`) also needs `runs.export`, which a `read` key holds. The API is part of the Pro and Agency plans (`PlanLimits.api`): a key of an organisation below Pro answers 402 and a Free organisation cannot make one. Owners and admins make and revoke keys (`api.keys`). `tests/unit/api-routes.test.ts` fails when a route is missing here or in the router.

| Route | Key scope | Action | Roles that hold the action |
| --- | --- | --- | --- |
| `GET /api/v1/sites` | `read` | `sites.read` | owner, admin, member, viewer |
| `POST /api/v1/sites/{id}/runs` | `run` | `runs.start` | owner, admin, member |
| `GET /api/v1/runs/{id}` | `read` | `runs.read` | owner, admin, member, viewer |
| `GET /api/v1/runs/{id}/findings` | `read` | `findings.read` | owner, admin, member, viewer |

## Row-level security of the per-organisation tables

Row-level security is a second net under the guards above, not a replacement: each public function still asks its own action first (`requireAction`, `tests/unit/authz.test.ts`). Every function that reaches one of the 10 tables several organisations share (referrals, trials, payments, contact caps, the organisations' projection, presence), one of the 14 root tables no organisation owns (the free check's counters and snapshots, the daily metrics, the checkout and seat holds, the host tables of the trial and referral rules, the payment store's tables; their functions are internal, and the one public read, `metrics.daily`, is the platform admin's) or one of the 27 tables below takes its policies from the shared builders in `lunora/policies` (`rlsQuery`, `rlsMutation` for public functions; `rlsInternalQuery`, `rlsInternalMutation` for internal ones, which grant everything because a scheduler job, the queue and an anonymous route carry no identity). The schema is `.rls("required")`: a function without such a step that touches one of these tables is refused with `RLS_REQUIRED` (a read no step has a read policy for, a write no step has any policy for), not served. The only table opted out is the rate limiter's `ratelimit_buckets` (`.public()`). `tests/unit/authz.test.ts` fails for a procedure that has no step of its builder and for a table that is neither under a policy nor `.public()`.

The tables below belong to one organisation each; their shard is the tenant, so every grant also requires the caller's active organisation to be the one the call runs on. A grant that names actions is the union of the actions of the functions that touch the table, so it is wider than any one function's guard. `org_settings` and `sites` are open to everyone acting in the organisation because every plan check reads `org_settings` and a hidden row would read as the Free plan; a share link reads the one `runs` row it names and `run_reports` as a whole, because the report of a run carries findings from the reports of earlier runs. A client reads only its own rows of `client_contacts`. Known gap: the policies do not separate one client from another on `sites`, `runs`, `run_reports` and `finding_states` (a client may read them over the shard); a policy-level filter would need a relation to `client_contacts`, which fails through `query().withIndex(...)`. The guard separates them: every public function a client can pass calls `requireClientSite`, `requireClientAccess` or `clientRun`, and `tests/unit/authz.test.ts` fails for one that does not. The `members` and `managers` grants do not narrow by the scopes of an MCP token or an API key, and the `acting` grant is wider than a token's scopes; a token reaches these tables only through functions whose `requireAction` applies its scopes first, and none reaches the `saas` functions the first two guard. A row filter through a relation was tried and left out: it returns an empty list through `query().withIndex(...)` (`tests/unit/rls-relations.test.ts`).

| Table | Read | Insert | Update | Delete |
| --- | --- | --- | --- | --- |
| `alert_channels` | `alerts.manage`, `sites.remove` | – | `alerts.manage` | `alerts.manage`, `sites.remove` |
| `check_allowance` | `runs.read`, `runs.start` | `runs.start` | `runs.start` | `runs.start` |
| `client_contacts` | `clients.manage`; a client, its own contact rows only | – | – | `clients.manage` |
| `client_invites` | `clients.manage` | `clients.manage` | `clients.manage` | `clients.manage` |
| `client_reports` | nobody | nobody | nobody | nobody |
| `clients` | `clients.manage`, `findings.read`, `runs.export`, `sites.create`, `sites.read`, `sites.remove`, `sites.update` | `clients.manage`, `sites.remove` | `clients.manage` | `clients.manage` |
| `finding_states` | `findings.read`, `findings.triage`, `runs.export`, `statement.draft`; a client | `findings.triage` | `findings.triage` | `findings.triage` |
| `legal_texts` | `sites.read` | – | – | – |
| `manual_checks` | `findings.read`, `findings.triage`, `statement.draft` | `findings.triage` | `findings.triage` | – |
| `org_settings` | anyone acting in the organisation (staff, token, client, share link) | `sites.remove` | `report.branding`, `sites.create`, `sites.remove` | – |
| `page_changes` | `sites.read` | – | – | – |
| `page_facts` | `sites.read` | – | – | – |
| `report_opt_outs` | nobody | nobody | nobody | nobody |
| `run_reports` | `findings.triage`, `runs.export`, `runs.read`, `statement.draft`; a client; a share link | – | – | – |
| `runs` | `activity.read`, `findings.read`, `findings.triage`, `runs.export`, `runs.read`, `runs.shots`, `runs.start`, `sites.remove`, `statement.draft`; a client; a share link, the one run it names | `runs.start`, `sites.remove` | `runs.start`, `sites.remove` | – |
| `saas_activity` | staff in any role | staff in any role | `sites.remove` | – |
| `saas_projects` | staff in any role | owner, admin | owner, admin | – |
| `site_a11y_pages` | `sites.read` | – | – | – |
| `site_check_headers` | `sites.remove` | – | – | `sites.remove` |
| `site_inventory` | `sites.read` | – | – | – |
| `site_links` | nobody | nobody | nobody | nobody |
| `site_logins` | `logins.manage`, `sites.create`, `sites.remove` | – | – | `logins.manage`, `sites.create`, `sites.remove` |
| `site_pages` | `pages.manage`, `sites.read`, `sites.remove` | `pages.manage`, `sites.remove` | – | `pages.manage`, `sites.remove` |
| `sites` | anyone acting in the organisation (staff, token, client, share link) | `sites.create`, `sites.remove` | `clients.manage`, `sites.create`, `sites.pause`, `sites.remove`, `sites.update`, `verification.check` | `sites.remove` |
| `statement_answers` | `statement.draft` | `statement.draft` | `statement.draft` | – |
| `terms_acceptances` | `terms.accept` | nobody | nobody | nobody |
| `terms_answers` | `terms.accept` | `terms.accept` | `terms.accept` | – |

## Pictures of findings

A picture of the element a finding names (plan 035, part B) is a clipped image of a customer's page and can show personal data. It is kept in the private R2 bucket `SHOTS_BUCKET` under `<organisation>/<run>/<id>` and has no public address: only these two routes of `lunora/http.ts` serve it, each after a query that builds the key from the verified caller's organisation and run (`runs.shotAccess`, `runs.sharedShotAccess`), never from the request. Answers are `cache-control: private, no-store`. A client, an MCP token, an API key and a request without a session get none; `tests/unit/finding-shots.test.ts` covers each.

| Route | Who | Guard |
| --- | --- | --- |
| `GET /report-shots/{runId}/{id}` | a signed-in member of the run's organisation | `runs.shots`, owner, admin, member, viewer |
| `GET /shared-report/{token}/shots/{id}` | the share token in the path, for the run it names only, while the plan has share links | none: the token |
