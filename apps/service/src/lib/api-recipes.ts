/**
 * The two ways the HTTP API is shown to people: plain `curl` calls, and a GitHub Actions job that starts a check after a deploy,
 * waits for it and fails when a new high finding appears. One source for the settings page and `docs/api.md`; the test that runs the
 * script against a live stack (`tests/integration/api-live.test.ts`) reads the same text.
 */

/** The placeholder a person replaces with the address of their check, shown where an address is needed. */
export const SITE_ID_PLACEHOLDER = "<website-id>";

export const curlRecipe = (origin: string): string =>
    [
        "# Websites der Organisation, mit ihrer id",
        `curl -H "Authorization: Bearer $LANTHARI_API_KEY" ${origin}/api/v1/sites`,
        "",
        "# Prüfung starten (Schlüssel mit „Lesen und Prüfungen starten“); die Antwort enthält die runId",
        `curl -X POST -H "Authorization: Bearer $LANTHARI_API_KEY" ${origin}/api/v1/sites/${SITE_ID_PLACEHOLDER}/runs`,
        "",
        "# Stand und Zahlen der Prüfung: state, counts und new (neue Beobachtungen nach Gewicht)",
        `curl -H "Authorization: Bearer $LANTHARI_API_KEY" ${origin}/api/v1/runs/<runId>`,
        "",
        "# Die Beobachtungen als JSON oder als CSV (Pro und Agency)",
        `curl -H "Authorization: Bearer $LANTHARI_API_KEY" ${origin}/api/v1/runs/<runId>/findings`,
        `curl -H "Authorization: Bearer $LANTHARI_API_KEY" -H "Accept: text/csv" ${origin}/api/v1/runs/<runId>/findings -o beobachtungen.csv`,
    ].join("\n");

/**
 * The shell script of the job: starts a check, waits up to 20 minutes, and exits non-zero on a failed check or a new high finding. The first check of a site and the first after a change of the rules (`baseline`) pass: what they find is not news, and an alert is not sent for it either.
 * A start that answers 402 with `error.reason` `allowance` (the month's checks on request are used up) passes with a note and checks nothing. A start that answers 409 (a check of the site is already running, perhaps from another deploy or the schedule) is tried again every 20 seconds, 30 times in all, so the job checks the site as the deploy left it and not as the running check found it; it fails with a note when that check is still running after 10 minutes. The 409 takes nothing from the allowance. Any other refusal, a 402 for a plan without the API included, fails the job at once. It prints no remaining count.
 */
export const waitScript = (): string =>
    [
        "set -euo pipefail",
        'api() { curl --fail-with-body -sS -H "Authorization: Bearer $LANTHARI_API_KEY" "$@"; }',
        "for attempt in $(seq 1 30); do",
        '  if started=$(api -X POST "$LANTHARI_URL/api/v1/sites/$LANTHARI_SITE_ID/runs"); then break; fi',
        '  echo "$started"',
        '  if [ "$(jq -r \'.error.reason // empty\' <<<"$started" 2>/dev/null || true)" = allowance ]; then echo "Das Kontingent an Prüfungen auf Anfrage ist für diesen Monat aufgebraucht. Es wurde nichts geprüft."; exit 0; fi',
        '  [ "$(jq -r \'.error.code // empty\' <<<"$started" 2>/dev/null || true)" = conflict ] || exit 1',
        '  if [ "$attempt" = 30 ]; then echo "Eine andere Prüfung dieser Website läuft nach 10 Minuten noch. Es wurde nichts geprüft."; exit 1; fi',
        '  echo "Eine Prüfung dieser Website läuft schon. Neuer Versuch in 20 Sekunden."',
        "  sleep 20",
        "done",
        'run=$(jq -r .runId <<<"$started")',
        "for _ in $(seq 1 120); do",
        '  result=$(api "$LANTHARI_URL/api/v1/runs/$run")',
        '  state=$(jq -r .state <<<"$result")',
        '  [ "$state" = running ] || break',
        "  sleep 10",
        "done",
        'jq . <<<"$result"',
        'if [ "$state" = running ]; then echo "Die Prüfung ist nach 20 Minuten nicht fertig."; exit 1; fi',
        'if [ "$state" = failed ]; then echo "Die Prüfung ist fehlgeschlagen."; exit 1; fi',
        'if [ "$(jq .baseline <<<"$result")" = true ]; then echo "Erste Prüfung oder neue Regeln: die Beobachtungen sind kein Ergebnis dieses Deployments."; exit 0; fi',
        'if [ "$(jq .new.high <<<"$result")" -gt 0 ]; then echo "Neue Beobachtungen mit hohem Gewicht."; exit 1; fi',
    ].join("\n");

export const actionsRecipe = (origin: string): string =>
    [
        "name: Barrierefreiheit prüfen",
        "on:",
        "  workflow_run:",
        "    workflows: [Deploy]",
        "    types: [completed]",
        "jobs:",
        "  check:",
        "    if: ${{ github.event.workflow_run.conclusion == 'success' }}",
        "    runs-on: ubuntu-latest",
        "    steps:",
        "      - name: Prüfung starten und auswerten",
        "        env:",
        "          LANTHARI_API_KEY: ${{ secrets.LANTHARI_API_KEY }}",
        `          LANTHARI_URL: ${origin}`,
        `          LANTHARI_SITE_ID: ${SITE_ID_PLACEHOLDER}`,
        "        run: |",
        ...waitScript()
            .split("\n")
            .map((line) => `          ${line}`),
    ].join("\n");
