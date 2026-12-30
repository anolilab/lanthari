# service

A multi-tenant SaaS on Lunora, scaffolded with the kit already composed:
organizations, projects, an activity feed, and a platform admin view. Every
query is a live subscription, so a change in one tab lands in the others with no
reload.

## Who Lanthari is for

Lanthari is an audit product for developers and small agencies. It checks what a website shows from outside, keeps the
history, and reports what changed since the last run; the site's own code fixes what it finds. A developer starts a check
from a pipeline through the HTTP API (Pro and Agency) and lets a coding agent read the findings as a work order through
the MCP server (all plans). It does not serve a consent banner, keeps no consent records and gives no legal assessment.

## Local development

Everything runs on one machine: the check engine, the app, billing and mail. Three commands, from the repo root:

```bash
pnpm install
pnpm service:setup   # writes apps/service/.dev.vars with fresh secrets; run it again after a pull, it only adds keys
pnpm service:dev     # starts the engine (:8090) and the app (:5173); Ctrl-C stops both
pnpm service:seed    # in a second terminal: demo organisations, sites and the logins below
```

`service:seed` prints the logins. All of them use the password `Test-Passw0rd-1!`:

| Login | Role | Sees |
| --- | --- | --- |
| `demo-owner@example.com` | owner | Demo Agentur, on Agency, paid through the dev payment provider |
| `demo-admin@example.com` | admin | Demo Agentur |
| `demo-member@example.com` | member | Demo Agentur |
| `demo-viewer@example.com` | viewer | Demo Agentur |
| `demo-solo@example.com` | owner | Demo Einzelkunde, on Free |
| `demo-platform@example.com` | platform admin | the admin view and support access |

Demo Agentur has four sites, one in each state: fully checked (with a new finding and two pinned pages), partly checked,
paused, and waiting for proof of ownership. The runs come from a recorded engine report
(`tests/fixtures/reports/sample-de.json`), so seeding checks no site. Running the seed again replaces the demo
organisations.

**Mail.** Nothing is delivered locally. Every mail (verification, password reset, invitation, alerts, failed payment) is
captured in Studio's **Mail** tab at `http://localhost:5173/__lunora`.

**The engine.** `pnpm engine:dev` (started by `service:dev`) is the check engine over HTTP on `127.0.0.1:8090`. It restarts
itself when engine code changes. It runs the consent and accessibility checks in the browser installed on this machine;
with `ENGINE_BROWSER=0` those groups come out as "not tested". At start it checks its own install (`playwright-core`, the consent data files, a browser) and exits before it listens when one is missing, so a broken image fails at deploy and not on a customer's check; on a machine without a browser, start it with `ENGINE_BROWSER=0` (or `ENGINE_SELF_CHECK=0`, see `docs/deploy-env.md`). It runs two of the four consent states at once with that browser (one with a hosted browser; `ENGINE_CONSENT_PARALLEL` sets it, see `docs/deploy-env.md`). It refuses private and local addresses,
as in production, so a local site cannot be checked: use a public site you control. The engine answers only requests the
service signed with `ENGINE_SECRET` (`pnpm service:setup` generates it): when you start the engine separately, give it the
same `ENGINE_SECRET` the service has. It refuses to start on a host other than loopback without one.

Deployed, nothing is started by hand: the engine is a Cloudflare Container (`lunora/containers.ts`, the image `Dockerfile.engine` at the
repository root, with Chromium in it). The Worker reaches it through the `CONTAINER_ENGINE_DURABLE` binding and signs every request with
`ENGINE_SECRET`, which the Container receives from the Worker's secrets; `ENGINE_URL` is only for development, or for an engine you host
yourself. Build the image by hand with `docker build --platform linux/amd64 -f Dockerfile.engine -t lanthari-engine .` from the repository root.

`pnpm fixture-corpus` (repo root) checks the engine against invented sites whose right answer is known from how each is built: consent banner variants, and a slow, hanging, looping, rate-limiting or challenging start page. A site that answers 429 (or 503 with `Retry-After`) is not asked again in that check, by any step: the check asks the start page once before a browser opens, and a ledger of the check (`src/lib/site-check/host-ledger.ts`) holds the page loader, the browsers and the link check back from that site. It runs the engine's steps in its own process, where an explicit address policy lets them reach the fixture's local port (the engine's server and the service never build one), and prints a table of fixture, expected, got, time and pass or fail (`--only <name>` picks some, `--list` names them; a fixture takes 20 to 70 seconds, so all of it runs for a long time).

A request carries three signed values: a timestamp (`x-engine-timestamp`), the HMAC of the timestamp and the body (`x-engine-signature`, `v1=`), and
the body's length in bytes with its own HMAC over the timestamp and the length (`x-engine-body-length`, `x-engine-length-signature`, `v1l=`). The
engine checks the length from the headers before it reads the body: a length over the route's cap (16 MiB for a check, 512 KiB for a batch, 1 MiB
for the rest) is a 413 with nothing read, exactly that many bytes are read, and a request without the signed length is refused with 401 before its
body is read. An engine without a secret (loopback only) reads up to each route's cap and checks nothing.

**Payments.** `.dev.vars` sets `PAYMENT_PROVIDER="dev"`. Checkout and the billing portal then open pages under `/dev/`
whose buttons send the events a payment provider would (paid, payment failed, renewed, plan changed, cancelled, grace
period over), through the real webhook path. It refuses to run unless `WORKER_ENV` is `development`, and a production
build does not contain it. To use Creem's test mode instead, remove `PAYMENT_PROVIDER` and set the `CREEM_*` keys.

**Time.** What would wait for real time runs on demand:

- a site's scheduled check: `dev:runScheduledNow` (owner or admin) from Studio's functions page;
- history pruning: `dev:ageRuns` moves a site's runs into the past, and the next run prunes them;
- a domain proof: "Nachweis überspringen" on a site's proof card (or `dev:skipVerification`, owner or admin) marks a new site as proven;
- the end of a payment's grace period: "Gnadenfrist abgelaufen" in the dev billing portal;
- the nightly backup: Studio's schedule page (`/__lunora/schedule`) runs the cron now.

**Changing `.dev.vars`** needs a restart of `service:dev`; it says so when the file changes.

### Tests

```bash
pnpm service:test       # unit tests
pnpm service:test:e2e   # the whole integration suite against the local stack (started if it is not running)
```

`service:test:e2e` seeds, runs every file in `tests/integration` and fails when a test fails **or is skipped**: a skip
means a missing dependency, not a pass. It checks no public site: the live run tests, which make the engine check a real
site, run only when you name one you control, `ENGINE_LIVE_TARGET=anolilab.com pnpm service:test:e2e`, and are left out
otherwise. CI runs it that way, offline (`.github/workflows/service-e2e.yml`).

### The MCP server

Coding agents connect at `/mcp` to read findings as a work order, mark them and start checks, for one organisation:
[docs/mcp.md](docs/mcp.md). It is on by default; `MCP_ENABLED="0"` turns it off.

### The HTTP API

A pipeline starts a check and reads its result with an organisation's API key under `/api/v1`: routes, errors, a `curl` recipe and a
GitHub Actions job in [docs/api.md](docs/api.md); the OpenAPI document is `/api/v1/openapi.json`.

### Alert channels

Alerts also go to Slack, Teams, Discord, Telegram, Google Chat and a signed webhook of the organisation's own. Chat is sent from
the Worker to each provider's own hosts; the webhook is sent by the engine, through its guarded connection:
[docs/alert-channels.md](docs/alert-channels.md).

### What needs real accounts

Google sign-in (an OAuth client), Creem (account and products), the Cloudflare deploy, and a mail domain for sending.
None is needed for local development.

## A tenant is a shard

`saas_projects` and `saas_activity` are `.shardBy("organizationId")`, so one
organization's data lives in one Durable Object. Isolation, per-tenant OCC and
per-tenant reactive fan-out follow from that line rather than from remembering a
`WHERE` clause.

Three pieces make it real:

- **`resolveIdentity`** (`lunora/server.ts`) turns the better-auth session and
  the caller's `member` row into the claim set declared in `lunora/identity.ts`.
  No function takes an `organizationId` argument — the tenant comes from the
  verified claim, because a client-supplied tenant id is a tenant-escape bug
  with a type annotation on it.
- **The client names the shard.** The routes read `api.saas.me` on the root
  shard and pass `{ shardKey: organizationId }` on every org-scoped call — see
  `src/routes/dashboard.tsx`. Without it every tenant would land in `__root__`.
- **`authorizeShard`** (`lunora/server.ts`) is the boundary. A caller may enter
  their active organization's shard and the root shard, nothing else, so the
  shard key a client sends cannot be someone else's.

The cross-tenant read the admin's organization list needs goes through
`saas_organizations`, a `.global()` projection served from D1, because a query
runs inside one shard and fanning out over every tenant per page view is a bill,
not a design. better-auth's organization hooks in `lunora/auth/index.ts` keep it
current as organizations are created, renamed, deleted and gain or lose members.
The list is paged, and its search, plan filter and totals run there too
(`saas.listOrganizations`, `saas.organizationTotals`), so the admin screen never
holds every tenant at once.

Billing is the deliberate exception: a provider webhook arrives with no tenant
to route by, so the payment tables live on the root shard and carry the
organization in `referenceId`. The plan catalog is `lunora/plans.ts`, read by
both the pricing page and the server's entitlements. Each plan's `apiCalls` is
its `api_calls` allowance per billing period; the free plan has none, so an
organisation needs a paid subscription before `track` and `check` grant anything.

## The admin view

`/admin` lists users, organizations and subscriptions for whoever holds the
platform `admin` role — better-auth's `user.role`, carried into Lunora as the
`appRole` claim. Nobody has it after sign-up; promote yourself in D1:

```bash
wrangler d1 execute lanthari-db --local --command "UPDATE user SET role = 'admin' WHERE email = 'you@example.com'"
```

Users are better-auth's, so the table talks to better-auth through
`src/auth-client.ts` rather than to a Lunora function. **Suspend** is a
better-auth ban — the user's sessions are revoked and sign-in is refused — and
**Unsuspend** lifts it. Two delays apply. `@lunora/auth` caches the session in a signed cookie for 60 s,
so the user's next requests can still resolve for up to a minute. A live
connection the user already has open keeps streaming until it reconnects or its
session would have expired, because nothing re-checks identity on an open socket. **Impersonate** signs you in as the user, with their
tenant's own authorization applied; the banner on every page says whose session
you are in and takes you back. It has to be on every page: the admin queries
refuse the user you are impersonating, so `/admin` is the one place you cannot
stop from.

Subscriptions are read from the root shard by `payment.adminSubscriptions`,
50 at a time, newest first; **Load more** fetches the next page. Every past-due
subscription comes from `payment.adminPastDueSubscriptions`, a read over the
`by_state` index, and is listed first whatever page it falls on, so the past-due
count is the whole table's; while pages remain, the paying count says it covers
only the rows loaded.

## Before you deploy

Every name a deployment is configured with (secrets, vars, bindings, the engine's variables and the build's) is one row of
[docs/deploy-env.md](docs/deploy-env.md): what it is, whether it is required, where its value comes from, whether the Lunora
CLI covers it, the default, and what happens when it is missing. The page is kept by hand: when code starts reading a new name, add its row. The secrets work itself is the Lunora CLI's (`lunora env generate`, `doctor`,
`push`, `diff`, and the secrets gate of `lunora deploy`); the table is the list of what it does not cover.

The path:

1. **Create the Cloudflare resources** with the Alchemy stack in `alchemy.run.ts`: the D1 database better-auth
   persists into (`lanthari-db`), the backup bucket (`lunora-backups`), the bucket for the finding screenshots
   (`lanthari-finding-shots`; all three in the EU jurisdiction) and the alert queues
   (`alert-queue`, `alert-queue-dlq`), the Studio's Zero Trust Access application (and the one-time PIN login method) and the
   Turnstile widget "Lanthari production" (values in `infra/edge.ts`; see "The Access applications and the Turnstile widget"
   below). Since 2026-12-19 it also holds, adopted and retained, what was set by hand in the zone: Always Use HTTPS, the minimum
   TLS version and HSTS as zone settings, the DMARC record, three notification policies and the mail rule that forwards the support
   address (the zone and the destination address are only looked up; HSTS is one year, set as `maxAge` in `infra/edge.ts`). Set
   `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` (Workers Scripts, D1, R2 and Queues: Edit, plus the Access and Turnstile
   permissions in Edit, and Zone Settings, DNS, Notifications and Email Routing Rules: Read for a plan, Edit for an apply),
   `ACCESS_OWNER_EMAIL` (the owner's address), `CLOUDFLARE_NOTIFICATION_EMAIL` (the address of the notification policies) and
   `SUPPORT_FORWARD_EMAIL` (the address the support mail is forwarded to, a verified destination of the account); none of them is
   in any file of the repository. Look at the plan, then deploy:

    ```bash
    pnpm infra:plan      # changes nothing
    pnpm infra:deploy    # creates what is missing, asks first; prints databaseId
    ```

    Put the printed `databaseId` in `wrangler.jsonc`'s `DB` binding (`lunora deploy` refuses the placeholder; the binding
    carries `"jurisdiction": "eu"`, like the database). Alchemy only
    provisions these resources: `lunora deploy` still ships the Worker and owns the bindings, the Durable Object
    migrations, the queue consumers, the cron, `vars`, `send_email` and the rate limiter, and secrets are pushed
    with `wrangler secret put` (step 2). The D1 database and the backup bucket are retained if they ever leave the stack, and an existing
    resource of the same name is adopted, not re-created. State is kept in `.alchemy/` (git-ignored); "State" below says why that
    is enough today and what moving it into the account would take.

    A bucket's jurisdiction cannot be changed after it exists, and its `wrangler.jsonc` binding needs the same
    `"jurisdiction": "eu"` (both R2 bindings, `BACKUP_BUCKET` and `SHOTS_BUCKET`, have it). The pictures bucket also has a
    rule that deletes objects after 760 days, behind the service's own deletion (see "Pictures of findings").

    Without Alchemy, `wrangler d1 create lanthari-db`, `wrangler r2 bucket create lunora-backups --jurisdiction eu` and
    `wrangler r2 bucket create lanthari-finding-shots --jurisdiction eu` do the same by hand, and
    `lunora doctor --fix` can create the database and write its id.

    **The Access applications and the Turnstile widget.** They exist already (made by hand); the program describes them exactly,
    so that an apply adopts them and changes nothing, and `RemovalPolicy.retain()` keeps a removed line from deleting a gate
    or the site key. `ACCESS_OWNER_EMAIL` is read when the program runs, which stops with a message when it is missing.

    - *Access application* ("Lanthari Studio" on `studio.lanthari.de`; the site itself has none since the launch): an
      application has no marker, so Alchemy finds it by its exact `domain` and takes it over (`adopt(true)`). A domain that does
      not match the live one creates a second application with another audience tag, so a plan that says *create* for one is a
      stop. The application has one inline policy (`Owner`: the owner's email or the Cloudflare login method). Not declared, so never changed: the allowed login methods (all of the account's), redirect and launcher
      settings, CORS. The audience tag of the Studio is printed as `studioAccessAud` and must equal `ACCESS_AUD` in
      `apps/studio/wrangler.jsonc`.
    - *Login methods*: the built-in Cloudflare one is only looked up (for the id its policy rule names); declaring it would write
      an empty configuration over its restriction to the account's members. One-time PIN is declared without a name, so it keeps
      the live one; its configuration is empty, so each run does one *update* with the same content. The Access organization is not declared: its provider writes the organization's whole state on every run.
    - *Turnstile widget*: Alchemy adopts a widget by its exact `name` and creates a new one (new site key, new secret) when no widget
      has that name. Keep `name` as it is. `region` cannot change: a live widget in another region would be replaced. The
      widget's secret is not an output of the stack, and it is written to `.alchemy/` like every attribute of state.

    **Before you apply them** (read-only): run `pnpm infra:plan` (or the manual `plan` job of the deploy workflow). Expect three
    resources as *adopted* (the Studio's Access application, One-time PIN and the widget; the Cloudflare login method is a
    lookup and is not a plan row) (not *create*, *replace* or *delete*), and no
    `LookupNotFoundError` or `OwnedBySomeoneElse`; any of those is a stop. A plan cannot show what an adopted resource's
    reconcile will write, so compare the live values with `infra/edge.ts` first: the four policies' rules and their order (a
    different order or an extra rule is rewritten to the declared one), the applications' names and session durations, the widget's
    domains (a domain that is live but not declared is removed), and that `studioAccessAud` matches. The token needs the Access and
    Turnstile permissions in Edit (the dashboard's names for them; which exact scopes the beta provider needs, the lookup of the
    Cloudflare login method included, is not verified).

    **Alchemy and the engine container.** The container applications (`lanthari-engine-durable`, and the old `lanthari-enginecontainer` kept for rollback during the scheduling migration) stay with `lunora deploy`
    (wrangler, from the `containers` block of `wrangler.jsonc`); they are not in `alchemy.run.ts`, and putting them there is not safe:
    two tools would own one application. Alchemy's `ContainerApplication` finds an application by name and adopts it, but a
    standalone one has no Durable Object binding, and its reconcile deletes and re-creates an application whose live Durable
    Object attachment differs from the declared one (`ContainerProvider.ts` of `@alchemy.run/cloudflare`, "Special case",
    ~line 1636). It would also publish its own build of the image: wrangler compares the application with its configuration on
    every `lunora deploy` and edits it back with a rollout (`apply$1` in `wrangler-dist/cli.js`, "no changes" / "EDIT"), so
    the two would swap the image on every deploy. A split by setting does not help either: the image map, the application name
    and the class binding are in the `containers` block (and the durable-object policy takes its default image and size from
    `lunora/containers.ts`), so none is left for Alchemy to own. The applications stay with wrangler; the image is changed in
    `wrangler.jsonc` and `Dockerfile.engine`, and the durable definition in `lunora/containers.ts`.

    **State.** `localState()` keeps state in `.alchemy/` of the directory the program ran in, and a CI runner starts without it.
    That is fine today only because every resource is adopted by name or domain on each run (and retained). `Cloudflare.state()`
    keeps it in the account instead (a Worker `alchemy-state-store` with secrets, deployed by the first run or by
    `alchemy state bootstrap`; in CI it needs `bootstrap` beforehand or `--yes`), but nothing moves the existing local state:
    the Cloudflare store defines no `migrate` in this version so
    `alchemy state migrate` refuses it. A switch would be
    `state: Cloudflare.state()`, one `alchemy state bootstrap` by the owner, then either starting empty (the first run re-adopts
    everything by name, as CI does now) or copying `.alchemy/` once with a script around `syncState` of `alchemy/State` (it mirrors: it deletes whatever the
    destination holds that the source does not). Not done here: it
    deploys a Worker and a token and changes what a stateless plan means (persisted state makes the resources' props diff, and a
    removed line a real delete unless it is retained).

2. **Set the secrets** of the one deployed environment (the default one of `wrangler.jsonc`) with `wrangler secret put`; the table
   says per name what it is and where the value comes from. A value is never typed on a command line or printed.

    The ones Lunora generates (`lunora env generate <NAME>` prints `NAME=value`; pipe only the value, wrangler drops the trailing newline):

    ```bash
    for name in LUNORA_ADMIN_TOKEN LUNORA_RELAY_SECRET BETTER_AUTH_SECRET; do
      pnpm exec lunora env generate "$name" | sed -n "s/^$name=//p" | pnpm exec wrangler secret put "$name"
    done
    ```

    A bare `lunora env generate` does not list `BETTER_AUTH_SECRET` (it lists `LUNORA_ADMIN_TOKEN`, `LUNORA_RELAY_SECRET` and an
    `AUTH_SECRET` this app does not read), so name it. Lunora does not make `DATA_ENCRYPTION_KEY` and `ENGINE_SECRET`:

    ```bash
    openssl rand -base64 32 | pnpm exec wrangler secret put DATA_ENCRYPTION_KEY
    openssl rand -hex 32 | pnpm exec wrangler secret put ENGINE_SECRET     # the engine's Container takes this value from the Worker
    ```

    Do not run these over a deployment that already holds the values: a new `DATA_ENCRYPTION_KEY` makes every stored secret
    unreadable (see "Backups and restore"), and a new `BETTER_AUTH_SECRET` signs everyone out.

    The values only you have, one at a time (each prompts for the value): `pnpm exec wrangler secret put LUNORA_ORIGIN_URL` and
    `BETTER_AUTH_URL` (the public `https://` origin), `MAIL_FROM`, and for billing and the free check
    `CREEM_API_KEY`, `CREEM_WEBHOOK_SECRET` and `TURNSTILE_SECRET`. Never set the development-only names (`WORKER_ENV`,
    `PAYMENT_PROVIDER`, `DEV_PAYMENT_SECRET`, `ALERT_CHANNEL_TEST_ORIGIN`), and `APP_BASE_URL` is a var, not a secret (step 3).
    `ENGINE_URL` is not set while the engine runs as the Container. The engine's other names (`ENGINE_HOST`, `ENGINE_PORT`,
    `CHROMIUM_PATH`, `BROWSER_WS_ENDPOINT`) are not Worker secrets: the image sets the first three, and for an engine you start by hand
    they go into its own environment.

3. **Check `wrangler.jsonc`**: it ships `vars.APP_BASE_URL` and the custom-domain route for `lanthari.de`, `workers_dev` and
   `preview_urls` off (the domain is the only way in), and the `send_email` binding pinned to the sender `noreply@tm.lanthari.de` (the onboarded sending subdomain).
   For another domain change all four together with `MAIL_FROM`, `BETTER_AUTH_URL` and `LUNORA_ORIGIN_URL`. `lunora doctor` also warns that `LUNORA_ORIGIN_URL` is not in `vars`: that is
   expected, the table keeps it a secret because a var of the same name would clash with it. Point the Creem webhook at
   `https://<your-domain>/payment/webhook`.

4. **Paid plans are off until you turn them on.** Without `PAID_PLANS_ENABLED=1` nobody can start a checkout and the pages show Pro and Agency as
   coming later. To sell them: replace the `prod_*` ids and check the prices in `lunora/plans.ts`, set the `CREEM_*` keys, then set
   `PAID_PLANS_ENABLED=1` (a plain `vars` entry or a secret).

   **The referral programme is off until you turn it on.** Without `REFERRALS_ENABLED=1` there is no referral link, no code is attributed when an
   organisation is created, no payment is booked as a commission, and the settings tab, the sign-up code and the privacy section are not shown (the
   terms say there is no programme). Leave it unset while the payment provider does not allow a merchant to pay commissions itself. A refund
   still takes back what was booked before; payments made while it was off are not booked later.
   Turning it on changes § 18 of the terms (`/terms`, `/en/terms`): raise `TERMS_VERSION` (`src/lib/terms-version.ts`) in the same deploy, so organisations accept the commission clause.

5. **Compare the secrets with the table**: `pnpm exec wrangler secret list` prints the names set on the Worker (never the
   values); every `required` row of the Worker section of the table must be there, and so must the `required for ...` rows of the
   features you use.

    `lunora env diff`, `doctor` and `push` without `--env` work on `.dev.vars`, the development file, so `diff` is not a
    production check. Never run `lunora env push` without `--env` for a deployment: it uploads `.dev.vars`, including
    `WORKER_ENV`, `PAYMENT_PROVIDER` and `DEV_PAYMENT_SECRET`, which it does not skip, and the deployed Worker would behave
    as development.

    `lunora deploy` ends with a secrets gate. It lists what the Lunora packages installed in the app need and checks the names on
    the Worker, whether or not the app reads them. For this app that includes five names the app never reads: `AUTH_SECRET`,
    `AUTH_URL` (it uses `BETTER_AUTH_*`), `RESEND_API_KEY` (mail goes through the `SEND_EMAIL` binding) and `CREEM_API_KEY` and
    `CREEM_WEBHOOK_SECRET` (billing is off). The gate checks that a name exists, never its value. An interactive run offers to mint
    the ones it can and only warns about the rest; without a terminal (CI) it stops with the missing names, and `--dry-run` does not
    run it at all. On a new account the five names must therefore exist before the first `lunora deploy`: put an unused random value
    in `AUTH_SECRET`, `https://<your-domain>` in `AUTH_URL` and a labelled placeholder in the other three (`wrangler secret bulk`
    with a JSON file), and replace the Creem pair when billing is turned on. It does not know the names this app reads itself
    (`DATA_ENCRYPTION_KEY`, `ENGINE_*`, `MAIL_FROM`, the Turnstile value): the table is the list for those. (Reported to Lunora as
    anolilab/lunora#1905.)

    A second environment (staging) is when `--env <name>` and `.dev.vars.<name>` (`lunora env generate --set`, `push`, `diff`)
    become the right tools. Wrangler then needs the bindings, vars and migrations repeated in an `env.<name>` block, because
    they are not inherited (the lunora-deploy skill, "Secrets").

6. **Check better-auth's columns** before a release that adds one. Locally better-auth adds a missing table or column on
   the first request (the `lastOrganizationId` field on `user`, which remembers the last organisation across sign-outs,
   came in that way). On the deployed database confirm it the same way, or apply the SQL from
   `compileMigrationsSql(auth.options)` with `wrangler d1 execute lanthari-db --remote` before the release goes out.

7. **The MCP server is on by default** (`MCP_ENABLED="0"` turns it off; see [docs/mcp.md](docs/mcp.md)). It needs three things before the
   deploy: `BETTER_AUTH_URL` set to this deployment's public `https://` origin (without it the server is off, with one log line),
   the three `MCP_*RATE_LIMITER` bindings from `wrangler.jsonc` `ratelimits` (without them a deployed worker answers 503 on `/mcp`, its
   card, the MCP sign-in and `/api/v1`), and the auth tables of the token and OAuth plugins from `compileMigrationsSql(auth.options)` applied to the
   deployed database (step 6).

8. **Leave `TOPIC_PAGES_INDEXED` unset until the production browser exists.** Set `TOPIC_PAGES_INDEXED=1` only then; until
   then the topic pages (`/pruefen`, `/en/checks` and their pages) are noindex, not in the sitemap and not linked from the start
   page, the menus, the footer or `llms.txt`. They stay reachable by their address. It is a plain `vars` entry or a secret, and a deploy needs no code change to turn it on.

9. **Every deploy, the first included, runs from a version tag, and a release makes the tag.** Each push to `main` updates one pull request,
   "chore(release): version packages", with the next version and its changelog, made by `vis release` from the conventional commits
   (`.github/workflows/release.yml`, `release` in `vis.config.ts`). `feat` raises the minor version, everything else the patch version; a commit that
   touches only documentation outside of `apps` is not a release. Merge that pull request to release: the workflow makes the tag `v<version>` and the GitHub release.
   It needs `SEMANTIC_RELEASE_GITHUB_TOKEN`, the token of an administrator, because only administrators may create a `v*` tag and a tag made with
   `GITHUB_TOKEN` starts no workflow. Pushing `v*` starts the `Deploy` workflow
   (`.github/workflows/deploy.yml`). Its `verify` job checks that the tagged commit is on `main`, then runs `vis run typecheck`,
   `test` and `deploy:dry` (every gate and the bundle, nothing published). Its `deploy` job runs in the `production` GitHub
   environment and does, in this order: `deploy:infra` (the D1 database, the two R2 buckets in the EU and the queues, created or
   adopted by name; their jurisdictions cannot be changed afterwards), the database id into `wrangler.jsonc` on the runner,
   `deploy:secrets` (the Worker secrets from the environment, see below) and `deploy` (`lunora deploy --health-check`). A manual run
   of the workflow runs `verify` and a plan of the infrastructure (`deploy:plan`, changes nothing): use it once before the first tag.
   Steps 1 to 5 above are what the workflow replaces; do them by hand only to deploy without it.

   **Secrets.** `scripts/worker-secrets-plan.ts` is the list. `BETTER_AUTH_SECRET`, `DATA_ENCRYPTION_KEY`, `LUNORA_ADMIN_TOKEN` and
   `LUNORA_RELAY_SECRET` are set only while the Worker lacks them: a second `DATA_ENCRYPTION_KEY` makes every stored secret
   unreadable and a second auth secret signs everyone out, so changing one is a by-hand `wrangler secret put`. `BETTER_AUTH_URL`,
   `LUNORA_ORIGIN_URL`, `MAIL_FROM` and `TURNSTILE_SECRET` follow the environment on every deploy; `ENGINE_URL`, `ENGINE_SECRET` and the
   `CREEM_*` pair are set when the environment holds a value and left alone when it does not. An empty required value stops the run.
   GitHub and the Worker cannot give a value back: keep a copy of the four generated ones in the password manager when you create them.
   Without a terminal `lunora deploy` mints and overwrites nothing; a secret that lunora knows and the Worker lacks stops the run
   with its name, and the names this app reads itself are not checked (the table is the list). The five names the gate asks for and
   the app does not read (see "Before you deploy") are not in `scripts/worker-secrets-plan.ts`: on a new account set them once by hand
   before the first tag.

   **The engine's image.** `lunora deploy` builds `Dockerfile.engine` with the Docker on the machine that runs it and pushes the image to
   the Cloudflare registry, every time. The image is meant to be the same, byte for byte, when no input of the engine has changed (`src/` as it is on disk,
   the package manifests and lockfile, `Dockerfile.engine`, the Debian packages of the day; checked with one Docker on one machine), so Cloudflare is given the same digest and has
   no reason to roll the container application (a rollout cuts off a check that is running). The base
   image is pinned by digest in `Dockerfile.engine`: move it (the comment there says how) when Node or Debian publish a security release.
   The GitHub runner has Docker; on a machine without a running Docker `lunora deploy --dry-run`
   stops at "no Docker-compatible engine is available", after codegen and the client build. The deploy token needs `Containers: Edit` and
   `Cloudchamber: Edit` besides what the Worker needs (whether the image push needs more has not been checked). The Container does not
   start without the Worker secret `ENGINE_SECRET`: set it before the first deploy that carries the Container.

   **On a new Cloudflare account, before the first tag:** the zones are active (nameservers moved); R2 is enabled; the account has a
   `workers.dev` subdomain even though the Worker does not use it (`PUT /accounts/<id>/workers/subdomain` with a name of your choice,
   which becomes a public hostname: the dashboard would derive it from the account name; without it the upload fails with error
   10063 after the build); the sending domain is onboarded in Email Sending (`MAIL_FROM` and the `send_email` binding use an address
   on it); the Turnstile widget exists. The deploy token needs no DNS right: Cloudflare attaches the custom domain itself. The health
   check probes `https://lanthari.de` after `lunora link` records it; a new custom domain can take longer than the probe waits, so a
   failed probe right after the first publish is not a failed deploy (reported as anolilab/lunora#1906).

   **Set up once on GitHub.** The `production` environment, limited to the branch `main` and tags `v*`, with a required reviewer: a pushed `v*` tag then waits for that person's approval. Without a reviewer it deploys at once, and the check that the commit is on `main` is the only gate, so do not tag until ready. Only administrators may create a `v*` tag (a tag ruleset). Secrets of that environment:
   `CLOUDFLARE_API_TOKEN` (Workers Scripts, D1, R2, Queues: Edit; Account Settings: Read; Workers Routes: Edit on the zone),
   `CLOUDFLARE_ACCOUNT_ID`, the three addresses `ACCESS_OWNER_EMAIL`, `CLOUDFLARE_NOTIFICATION_EMAIL` and `SUPPORT_FORWARD_EMAIL`, the eight required names of the secrets list and, later, the optional ones. Variables, defined as
   **repository** variables (Settings, Secrets and variables, Actions, Variables), not only on the environment: the dry run of the
   `verify` job runs outside the `production` environment and reads repository variables only, and a build without the first two stops. They are
   public values, not secrets (a site key and a flag): `VITE_TURNSTILE_SITE_KEY` and `VITE_AUTH_CAPTCHA` (set to `1`: `wrangler.jsonc` turns the Worker's bot check on, and a production build without both stops, because nobody could sign in), and, when used, `VITE_POSTHOG_API_KEY` and `VITE_POSTHOG_HOST` (inlined
   into the client). The deploy job reads the same repository variables; a variable of the same name on the `production` environment overrides the repository one there, so delete it from the environment or keep both equal. A deploy from a laptop must export the same variables on its command line. The database id is written into `wrangler.jsonc` on the runner only: it is
   not committed and not kept as an artifact, and every deploy looks it up again. The schema baseline (`lunora/.lunora-schema.json`) belongs in the pull request that changes `lunora/schema.ts`: `pnpm --filter service run check:schema-baseline --update` writes it. `Actions` must be able to start jobs on
   the account: a failed payment stops every workflow before its first step.

Users, organizations, members and invitations live in better-auth's own tables;
`saas_organizations` is a projection of them, never a second source of truth.

## Pictures of findings

A verified site's check takes a clipped, highlighted picture of the first element of each violated accessibility rule of the
pages it scans: the sample's and the pages of the rotation's batches (plan 035, part B). The picture can show personal data of
the customer's own page, so it is handled as data of the organisation:

- **Taking.** `runs.execute` sends `screenshots: true` to the engine, on the check and on each batch of the rotation
  (`POST /accessibility`), only for a verified site and only when `SHOTS_BUCKET` is bound (the free one-off check never asks). The
  engine skips pages of the login step, pages it reached by typing into a field and elements it cannot name exactly; form controls
  are masked in the picture. The pictures come back in `shots` of the `/check` and `/accessibility` answers, by page and selector,
  outside the report and outside the ticket; a batch's pages travel to the check without them. A batch that gets no answer adds none.
- **Keeping.** At most 30 pictures per run of at most 150 KB each, JPEG only, for the sample and all batches together: the service
  stores the sample's first and the batches get what it left (a sample with 25 leaves 5), and it stops asking batches once it holds
  30. The engine keeps its own limits per request and the service checks them again (`lunora/lib/shots.ts`), whatever the engine
  sends. A picture is stored in the private bucket under `<organisation>/<run>/<id>`; `id` is a hash of the finding's anchor, the page and the selector. The stored report names it on the
  finding's place (`locations[i].image`: id and size, never bytes). A finding carried over from an earlier check shows none of that
  check's pictures.
- **Showing.** Only two routes serve a picture, both in `lunora/http.ts`: `GET /report-shots/{run}/{id}` for a signed-in member who
  may read runs (`runs.shots`, see `docs/authz-matrix.md`), and `GET /shared-report/{token}/shots/{id}` for the run a share token
  names. The key is built from the verified organisation and run, never from the request; answers are `private, no-store`. There is
  no public bucket address. The client view, the free check and the example report show none.
- **Deleting.** With the run (history pruning), with the site (`runs.eraseSiteRuns`) and with the organisation
  (`privacy.eraseOrganization`): each schedules `shots.erase`, which empties the run's or the organisation's prefix, because a mutation
  cannot reach R2. A job that cannot finish (the bucket errs, or more than twenty thousand objects) runs again after a minute, then after
  two, four and so on, six times in all; what is left after that is the bucket's own 760-day rule's. A run deleted while it was running has
  its pictures deleted again when its result is refused (not when another delivery of the same job finished the run first).

Without `SHOTS_BUCKET` (a local engine, a test) no picture is asked for or shown; everything else is unchanged.

## Backups and restore

Two stores hold data, and each has its own backup.

**Lunora data** (sites, runs, reports, billing, counters, the organisation list): a nightly job (03:00 UTC, `backupCron`
in `lunora/server.ts`) exports every organisation shard, the root shard and the `.global()` tables as one NDJSON snapshot
with a manifest into the R2 bucket `BACKUP_BUCKET`. It is the platform's own backup, not the `backup` registry item:
that one reads through one shard's `ctx.db`, so it would back up the root shard only and leave out every organisation's
sites, runs and reports while its row counts still look healthy. The job finds the organisation shards through
`ShardRegistryDO` (`SHARD_REGISTRY`), which needs `LUNORA_RELAY_SECRET`.

**better-auth data** (users, sessions, members, invitations) lives in the D1 database `DB`, which the export above does
**not** contain: back it up with D1's own tools. D1 keeps 30 days of point-in-time history
(`wrangler d1 time-travel info lanthari-db`, restore with `wrangler d1 time-travel restore lanthari-db --timestamp <time>`),
and `wrangler d1 export lanthari-db --remote --output auth.sql` takes a file copy; do that before risky changes.

Before the first deploy, step 2 of "Before you deploy" sets `LUNORA_ADMIN_TOKEN` (the scheduled export and the CLI run under
it), `LUNORA_RELAY_SECRET` and `DATA_ENCRYPTION_KEY` (the bucket itself comes from `pnpm infra:deploy`, step 1 above).

`DATA_ENCRYPTION_KEY` is a key of its own so that rotating `BETTER_AUTH_SECRET` never makes stored secrets unreadable. Without
it (or with fewer than 32 characters) a feature that stores a secret turns itself off instead of storing it in the clear.
A new key makes every sealed secret unreadable, so never set it again over a deployment that holds data.

To rotate it, put the old value in `DATA_ENCRYPTION_KEY_PREVIOUS` in the same deploy that sets the new `DATA_ENCRYPTION_KEY`.
Stored secrets name the key they were sealed with, so they keep opening and are sealed under the new key the next time they are
saved; remove the previous key once nothing is left under it. A stored secret that no key opens shows as "Angaben nicht lesbar"
in the Partner tab and its CSV, and the Worker logs `SECRET_UNREADABLE` (never the value).

Without `LUNORA_ADMIN_TOKEN` no admin endpoint answers and no backup runs, so a deploy without it has no backup. Check that
a snapshot appears the morning after the first deploy: open the bucket `lunora-backups` in the Cloudflare dashboard
(R2, folder `backups/`). `backupRetain` only reports how many snapshots lie
past the window; the deletion is the bucket's own rule (`BACKUP_RETENTION_DAYS` in `alchemy.run.ts`, 30 days, applied by
`pnpm infra:deploy`), which removes a snapshot and its manifest once they are 30 days old. Every snapshot is a complete file
that restores on its own, so removing the old ones never breaks a newer one. The rule also removes the newest snapshot
30 days after the nightly job last wrote one: if it stops (no `LUNORA_ADMIN_TOKEN`), the bucket is empty a month later, so
look into the bucket now and then. `lunora backup prune` still removes snapshots past `backupRetain` by hand (it asks first).

**Restore.** A snapshot restores the Lunora data to the moment it was taken. Stop writes first (take the route
offline or pause the worker), then fetch the snapshot and its manifest with wrangler, compare the checksum, and restore the file
(the token needs Workers R2 Storage: Read):

```bash
cd apps/service
export LUNORA_ADMIN_TOKEN=...             # the production token
name=lunora-backup-2026-12-26T03-00-34-000Z.ndjson   # one a night, 03:00 UTC; the names are in the bucket
mkdir -p .lunora-backups
pnpm exec wrangler r2 object get "lunora-backups/backups/$name" --remote --jurisdiction eu --file ".lunora-backups/$name"
pnpm exec wrangler r2 object get "lunora-backups/backups/$name.manifest.json" --remote --jurisdiction eu --pipe
shasum -a 256 ".lunora-backups/$name"      # must equal the manifest's sha256
pnpm exec lunora backup restore ".lunora-backups/$name" --mode replace --dry-run --prod --url https://<domain>
pnpm exec lunora backup restore ".lunora-backups/$name" --mode replace --yes --prod --url https://<domain>
```

Delete the downloaded file afterwards: it holds customers' data. `lunora backup list|restore --bucket default` does not work on this
deployment: it reads the bucket through the worker's storage endpoints, which are not configured (`STORAGE_NOT_CONFIGURED`).

A relative path is needed: an absolute `--dir` is read as a folder below the current one. `--verify` works only with an id from
a `--dir` that holds a `manifest.json`, not with a file path, which is why the checksum is compared by hand. `--dry-run` prints per table what would be added, replaced and deleted, and `--mode replace`
makes each table match the snapshot, so rows written after it are removed: that is why writes must be stopped. A restore into
an empty staging deployment uses the default `--mode require-empty`, which refuses when the tables hold rows. The admin
audit warning at the end ("the importGlobal audit entry was not recorded") is harmless. A shard that did not exist when the
snapshot was taken is not emptied by `replace`; delete such an organisation through the app. For a recovery to a moment inside
the last 30 days, `lunora backup pitr --at <ISO time> --shard <organisation id>` restores one shard in place.

After a restore, sign in, open a site's latest report and run `pnpm canary`.

Rehearsed on 2026-12-26 with the production snapshot of that night, restored into an empty local stack: the checksum matched, all
1,143 rows were imported, and an export made afterwards held the same rows, field by field. The better-auth database was exported
(`wrangler d1 export`, three seconds, in which the database may not answer) and loaded into an empty SQLite file: 25 tables, integrity
check clean, the row counts not compared with production. Not rehearsed: a restore over the running production deployment,
point-in-time recovery, and opening the stored secrets, which needs the same `DATA_ENCRYPTION_KEY`.

After a restore, compare the row count of the first export with the snapshot's. An export starts from the shards that have
registered, and a shard registers just after its first write: one that wrote in the last moments can be missing.

## Objections to the free check

When the operator of a website, or a person named on it, asks that its result is deleted and the site is not read again, sign in as the platform admin and open
`/admin?tab=pruefung` ("Kostenlose Prüfung"): enter the host or the address and press "Sperren und Ergebnisse löschen". That deletes the website's stored results
(with and without `www.`, both languages) and puts it on the block list, so the free check refuses it before it reads anything. "Ergebnisse löschen" deletes only the
results, "Sperre aufheben" takes the website off the list. The stored results are in the nightly backups for up to 30 days.

Below the form the same page lists the websites whose result is still stored, so those checked in the last seven days, with the time and the language. Who checked is not stored. From which
kind of our pages the checks were started (start page, topic page, comparison, blog, the check page itself, another page) is counted per day and shown under "Kennzahlen".

The three buttons call the platform-admin actions of `lunora/public-check-admin.ts`. From a shell, with `LUNORA_ADMIN_TOKEN` exported (the internal functions behind
them are not reachable from outside):

```bash
lunora run public_check_admin:adminBlockHost --as <admin user id> --claims '{"appRole":"admin"}' --shard __root__ --args '{"host":"example.de"}' --url https://<domain>
```

`adminRemoveHost` and `adminUnblockHost` take the same arguments. The answer is `{ "blocked": …, "deleted": …, "host": … }`.

## Layout

| Path                    | What it is                                                           |
| ----------------------- | -------------------------------------------------------------------- |
| `lunora/server.ts`      | The worker: auth, identity, the shard gate, payments, HTTP routes    |
| `lunora/schema.ts`      | Your tables, with the kit's merged in via `.extend(saas.extension)`  |
| `lunora/identity.ts`    | The claim contract — `userId`, `activeOrganizationId`, roles         |
| `lunora/plans.ts`       | The plan catalog — pricing page and entitlements both read it        |
| `lunora/saas/`          | The kit's queries and mutations                                      |
| `lunora/saas-ui/core/`  | The view model — framework-agnostic, imports no framework            |
| `lunora/saas-ui/react/` | The React components                                                 |
| `src/routes/`           | Your app. The routes own the subscriptions; the cards own the pixels |
| `src/auth-client.ts`    | better-auth's browser client — the admin's user table and the banner |

Every file under `lunora/` is yours to edit; `lunora registry add` three-way
merges on upgrade rather than overwriting.

`projects` is a placeholder for whatever your product actually is. It is here so
the kit ships a working CRUD surface — table, form, optimistic write, live
update — rather than an empty shell.
