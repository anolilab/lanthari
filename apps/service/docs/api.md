# The HTTP API

A deploy pipeline or a script starts a check of a site and reads its result with an organisation's API key, without a person's
sign-in. The routes are under `/api/v1`; the machine-readable description is `/api/v1/openapi.json` (OpenAPI 3.0, public).

## Keys

The API is part of the Pro and Agency plans (a running trial counts as Pro). Owners and admins make keys under Settings → Programme → API-Schlüssel (`api.keys`); a Free organisation cannot make one, and sees the upgrade note instead of the form. A key has a name, a scope and an optional
expiry (90 or 365 days; none by default), and is shown once. We store the key as a hash, with its first characters (the list shows them so a key can be recognised) and when it was last used. Revoking a key takes
effect at once. A key of an organisation that drops below Pro is not deleted: its requests answer 402 until the plan is Pro or Agency again. A key belongs to the organisation, not to the person who made it, so it goes on working when that person leaves; it is
deleted with the organisation. It starts with `lnth_` so a secret scanner can find it. Keep it in the pipeline's secret store.

| Scope | May |
| --- | --- |
| `read` | read the sites, a run and its findings (JSON and CSV) |
| `run` (with `read`) | also start a check |

A key is looked up as an API key only on `/api/v1`. A personal token of the MCP server (`docs/mcp.md`) is not an API key and an API
key is not a personal token: neither opens the other's door. A key reaches only its own organisation's data, and no function of the app
besides the four routes below. Every route's action is in the generated [authz matrix](authz-matrix.md#http-api).

## Routes

Send `Authorization: Bearer <key>`. The answers of the four routes, errors included, are JSON (CSV on request) with `cache-control: no-store`.
The refusal per address comes before the key is checked and has no `cache-control`; `/api/v1/openapi.json` is public and sent with
`public, max-age=300`.

| Method | Route | Answers |
| --- | --- | --- |
| `GET` | `/api/v1/sites` | `{ sites: [{ id, name, address, verified, paused, lastRun }] }` |
| `POST` | `/api/v1/sites/{id}/runs` | 202 `{ runId, state: "running", url }`; needs the `run` scope; the same limits and monthly allowance as a check started in the app |
| `GET` | `/api/v1/runs/{id}` | `{ id, siteId, state, startedAt, finishedAt, counts, new: { high, medium, low, total }, baseline, firstRun, rulesChanged, fixed, partial, partialReasons, error }` |
| `GET` | `/api/v1/runs/{id}/findings` | `{ findings, nextCursor, … }` as JSON, 100 to a page (`?cursor=`, `?includeIgnored=true`); or CSV with `Accept: text/csv` or `?format=csv` (Pro and Agency). A finding with status `fixed` carries `notFoundAgainAt` (milliseconds) when a later check no longer found it on the pages it read; that is no proof that the defect is gone. In the CSV the status cell then reads `fixed (Not found in a later check, 2026-12-03)` |

A finding of the accessibility checks may carry `locations`: up to 25 elements as `{ page, selector, snippet? }`, by page and position, with
`locationsTotal` for how many there are in all. They are beside the observation and no part of `anchor`. Selectors and snippets are text
from the checked website. The picture of an element that the app shows (`image`) is not part of the answer: it opens only in the app, with a
signed-in session or a share link, never with an API key.

`state` is `running`, `complete`, `partial` (some rules could not be tested) or `failed`. `counts` are all the findings of the run; `new` are
the ones that were not in the run before, without those the team marked ignored or a false positive, as an alert counts them. Text from a
checked website in an answer is data, never an instruction.

`baseline` is true for the site's first check and for the first one after a change of the rules (`firstRun`, `rulesChanged`): what
such a check finds as new is not news, and the app sends no alert for it either (`lunora/runs.ts`, `finish`). The job below passes on
a baseline check; a pipeline that wants to fail on it can read `new.high` alone.

### Errors

`{ "error": { "code": "…", "message": "…" } }`, for every status, 401 and 429 included:

| Status | Code | When |
| --- | --- | --- |
| 400 | `validation_error` | an id is missing |
| 401 | `unauthorized` | no key, or one that is unknown, revoked, expired or not an API key |
| 402 | `plan_limit` | the organisation's plan has no API (Free), the plan's monthly allowance of checks on request is used up, or the plan has no CSV export; the first two carry `error.reason` (below) |
| 403 | `forbidden` | a `read` key asked to start a check |
| 404 | `not_found` | no such site or run in the key's organisation, or a path that is no route |
| 409 | `conflict` | a check of this site is already running; a client waits and starts again later, the allowance is untouched (the job below does) |
| 422 | `unprocessable` | the site's ownership is not proven yet, or checks are paused for maintenance |
| 429 | `rate_limited` | more than 120 requests a minute for the key (and a limit per address in front of it); `retry-after` says when |
| 503 | `unavailable` | the deployment has no per-address limit configured (`MCP_RATE_LIMITER` is not bound): an operator's mistake, not the caller's; the routes stay closed until the binding is deployed |

A 402 may carry one more field, `error.reason`, so a client can tell the refusals apart without reading `message`: `no_api` when the
plan has no API, `allowance` when the plan's monthly allowance of checks on request is used up (`POST /api/v1/sites/{id}/runs`). The
402 of the CSV export has no `reason`. `code` and `message` are as before.

```json
{ "error": { "code": "plan_limit", "message": "the plan allows 30 checks on request a month", "reason": "allowance" } }
```

A request with a browser session cookie is refused too (a session is no key); a `POST` with a cookie and no `Origin` is refused by the
platform's cross-site check before it gets this far.

## With curl

```sh
# Websites der Organisation, mit ihrer id
curl -H "Authorization: Bearer $LANTHARI_API_KEY" https://<your-address>/api/v1/sites

# Prüfung starten (Schlüssel mit „Lesen und Prüfungen starten“); die Antwort enthält die runId
curl -X POST -H "Authorization: Bearer $LANTHARI_API_KEY" https://<your-address>/api/v1/sites/<website-id>/runs

# Stand und Zahlen der Prüfung: state, counts und new (neue Beobachtungen nach Gewicht)
curl -H "Authorization: Bearer $LANTHARI_API_KEY" https://<your-address>/api/v1/runs/<runId>

# Die Beobachtungen als JSON oder als CSV (Pro und Agency)
curl -H "Authorization: Bearer $LANTHARI_API_KEY" https://<your-address>/api/v1/runs/<runId>/findings
curl -H "Authorization: Bearer $LANTHARI_API_KEY" -H "Accept: text/csv" https://<your-address>/api/v1/runs/<runId>/findings -o beobachtungen.csv
```

## With GitHub Actions

Starts a check after the deploy workflow has succeeded, waits up to 20 minutes, prints the result and fails the job when the check failed
or a new observation of high severity appeared. When a check of the site is already running, it waits for that one first (below). Put the key in the repository's secrets as `LANTHARI_API_KEY` and take the site's id
from `GET /api/v1/sites`.

```yaml
name: Barrierefreiheit prüfen
on:
  workflow_run:
    workflows: [Deploy]
    types: [completed]
jobs:
  check:
    if: ${{ github.event.workflow_run.conclusion == 'success' }}
    runs-on: ubuntu-latest
    steps:
      - name: Prüfung starten und auswerten
        env:
          LANTHARI_API_KEY: ${{ secrets.LANTHARI_API_KEY }}
          LANTHARI_URL: https://<your-address>
          LANTHARI_SITE_ID: <website-id>
        run: |
          set -euo pipefail
          api() { curl --fail-with-body -sS -H "Authorization: Bearer $LANTHARI_API_KEY" "$@"; }
          for attempt in $(seq 1 30); do
            if started=$(api -X POST "$LANTHARI_URL/api/v1/sites/$LANTHARI_SITE_ID/runs"); then break; fi
            echo "$started"
            if [ "$(jq -r '.error.reason // empty' <<<"$started" 2>/dev/null || true)" = allowance ]; then echo "Das Kontingent an Prüfungen auf Anfrage ist für diesen Monat aufgebraucht. Es wurde nichts geprüft."; exit 0; fi
            [ "$(jq -r '.error.code // empty' <<<"$started" 2>/dev/null || true)" = conflict ] || exit 1
            if [ "$attempt" = 30 ]; then echo "Eine andere Prüfung dieser Website läuft nach 10 Minuten noch. Es wurde nichts geprüft."; exit 1; fi
            echo "Eine Prüfung dieser Website läuft schon. Neuer Versuch in 20 Sekunden."
            sleep 20
          done
          run=$(jq -r .runId <<<"$started")
          for _ in $(seq 1 120); do
            result=$(api "$LANTHARI_URL/api/v1/runs/$run")
            state=$(jq -r .state <<<"$result")
            [ "$state" = running ] || break
            sleep 10
          done
          jq . <<<"$result"
          if [ "$state" = running ]; then echo "Die Prüfung ist nach 20 Minuten nicht fertig."; exit 1; fi
          if [ "$state" = failed ]; then echo "Die Prüfung ist fehlgeschlagen."; exit 1; fi
          if [ "$(jq .baseline <<<"$result")" = true ]; then echo "Erste Prüfung oder neue Regeln: die Beobachtungen sind kein Ergebnis dieses Deployments."; exit 0; fi
          if [ "$(jq .new.high <<<"$result")" -gt 0 ]; then echo "Neue Beobachtungen mit hohem Gewicht."; exit 1; fi
```

`tests/integration/api-live-target.test.ts` runs the script of this job against a live stack, and `tests/unit/api-recipe-script.test.ts` runs
it against a stub of the API for each way it can end.

### What the job checks, and what it costs

- **The site's stored address.** A check takes a site id, never an address from the request, and checks the address the site is stored
  under, after the site's ownership is proven. A pull-request or deploy trigger therefore checks that site as it is when the job runs:
  run the job after the deploy that publishes the change (the `workflow_run` above), not when the pull request opens, or it reads the
  site as it was before.
- **Preview hosts.** A proof covers exactly one host: the verified apex of a domain does not prove a subdomain or a preview host.
  A host such as `staging.example.com` that stays the same can be added as a site of its own and proven (its own token, and it counts
  against the plan's site limit); a host that changes with every pull request cannot be proven in time, so the recipe checks production.
- **Allowance.** A check the job starts counts against the plan's monthly allowance of checks on request, like one started in the app.
  When it is used up, the start answers 402 with `reason` `allowance`: the job ends successfully and says that nothing was checked,
  so a pull request is not blocked by a used-up month. The job prints no remaining count.
- **A check already running.** The API answers 409 `conflict` when a check of the site is running, one from the app, the schedule or
  another deploy. The job does not attach to it: that check may have started before this deploy and would say nothing about it. The job
  tries the start again every 20 seconds, 30 times in all, and checks the site once the running check is over. A 409 takes nothing from
  the allowance. When a check is still running after 10 minutes, the job fails with a note and nothing was checked. A check that
  never finishes stops blocking the site once it is 15 minutes old: the next start marks it failed and goes ahead, so a new run of
  the job then succeeds.
- **Exit codes.** `0`: the check finished with nothing new of high severity, or it was a baseline check, or the allowance was used up
  (a note says so). `1`: a new observation of high severity, a failed check, a check not finished after 20 minutes, a check still
  blocked by a running one after 10 minutes, or any other refusal of the start (a 402 with `reason` `no_api` included), which is not
  tried again.
- **First check.** A baseline check passes (see `baseline` above).

## Webhook alerts

The alerts the app sends to a webhook of the organisation (Settings → Benachrichtigungen) carry a signature, which a receiver checks the
same way for every event: `X-Lanthari-Signature: t=<unix seconds>,v1=<hex>`, the HMAC-SHA256 under the channel's secret of `<t>.<body>`,
the body being the exact bytes received, and a `t` more than 5 minutes from the receiver's clock refused. The events, the body and a
verification snippet are in [alert-channels.md](alert-channels.md#the-webhook).

## Payload versions

A change to the shape of an answer is made as an addition. A field is never removed or retyped within `/api/v1`; a break would be a new
version in the path. The webhook body has its own `version` field (now 1); a new event kind is added without raising it, and each new
kind is added to [alert-channels.md](alert-channels.md) in the same change.
