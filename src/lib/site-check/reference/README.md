# Reference sites for the consent checks

Small invented sites, each with a written-down correct result. They run through the real capture (four consent states in a
real Chromium, frames refused, the default settle time, and a 60-second budget per state; a deployment gives 27 seconds, which `state-budget.browser.test.ts` runs for the late-banner search) and every consent rule, so a change that moves any result fails a
test. The pages are hand-written and reach no real site: the server listens on `127.0.0.1`, and the third party is a name
under `.localhost`.

| File                        | What it is                                                                                |
| --------------------------- | ----------------------------------------------------------------------------------------- |
| `page.ts`                   | One page builder. `correct` is the base; each variant changes one behaviour of it.        |
| `variants.ts`               | The sites and the exact result that is right for each.                                    |
| `server.ts`                 | Serves `/<name>/` for each variant.                                                       |
| `run.ts`                    | Four captures, sealed and put together as the route does, then every consent rule.        |
| `reference.browser.test.ts` | The suite. Needs Chrome or Chromium; skipped without one. Over twenty minutes.            |
| `coverage.test.ts`          | Runs without a browser, also in the normal CI test job.                                   |
| `fixture-sites.ts`          | Sites for the time and deadline paths, each with a line that says what is right.          |
| `root-site.ts`              | Serves such a site from the root of a port of its own (a full check starts there).        |
| `full-check.ts`             | One full check of a local site, browsers included, through an explicit address policy.    |
| `deadline.browser.test.ts`  | Runs the full check against each of those sites. Needs a browser; up to two minutes each. |

```sh
pnpm test:reference                      # every file, one after the other (--no-file-parallelism): the time and deadline sites measure time, and two browser jobs at once would load the machine
REFERENCE_DUMP=/tmp/out.json pnpm exec vitest run src/lib/site-check/reference/reference.browser.test.ts   # what each site produced
```

## What the expected result says

`expect.results` is exact: every rule that reports anything, with the states of its results; a rule that reports nothing is
absent. The rule that reports values and no verdict (`consent-button-values`) shows as `owner-question`
on every page whose banner and buttons were read. `consent-gpc-signal` shows only where the signal changes what the page does. A page the check cannot read must show `not-tested` with a reason, never a clean result.

The right result is decided from the rule's text and the guidance it cites. It is not copied from what the engine printed.
Where they differ, `expect.disputed.today` states what the engine gives now, exactly, with the reason. The variant then
stays green while the engine is unchanged and goes red the day it changes, either way; delete the `disputed` entry when
the engine is fixed.

## Adding a site

1. Reproduce the case as `correct` with one change (`PageOptions` in `page.ts`).
2. Write the result that is right, from the rule file.
3. Run it. If the engine disagrees, add `disputed` and open an issue; do not copy the engine's answer into `results`.

`coverage.test.ts` fails when a consent rule has no site that gives it a result, when an expectation names a rule that is
gone, and when a rule is listed as not driven while a site gives it a result.

## Time and deadline sites

A full check starts at the root of a host, and no public host is slow, loops or limits on request, so `fixture-sites.ts` invents them: a start page that
answers after eight seconds, a consent tool's script that never answers, twelve linked and sixty listed pages that all take nine seconds, a redirect
loop, a page that sends the browser back to itself with a script, a 429 with `Retry-After`, and the page of a bot challenge. Each is served from a port of its own and is read by the whole check (`full-check.ts`
composes the engine's steps in this process and hands them an explicit `host:port` address policy; the engine's own server refuses a local address and never
builds one). Every site must end inside `CHECK_LIMIT_MS`, and its checks say what the report must say: a finding, a "not tested" row with a reason code,
or a clean result. A check the engine does not meet is listed as `unmet` with the reason, so it goes red the day the engine meets it (every check of these sites is met today, so none is listed). A site that answers 429 is asked once and then left alone, a start page that loops is asked for the redirect limit and no more, and a page that loads itself again and again is stopped at the browsers' cap (`host-ledger.ts`): the sites hold the request counts of each.

The same sites and the banner variants run from the command line with `pnpm fixture-corpus` (`--only <name>`, `--list`), which prints a table of fixture,
expected, got, time and pass or fail.

## Limits

- The three Google Consent Mode rules judge requests to real Google measurement hosts, which a page on this machine cannot
  make. The synthetic captures in `rules/consent` cover them; `coverage.test.ts` names them.
- A banner is recognised only through the maintained consent-tool package's rules, so the pages reuse markup one of its rules
  matches. The package is never copied or patched.
- `consent-frame-not-loaded` is by design never a finding: its only result is "not tested" for each refused frame.
- Known limits, each held by a site so that a change shows: a banner inside a frame (`iframe-banner`, frames are refused), inside an open or a closed
  shadow root (`shadow-banner`, `closed-shadow-banner`), and one that shows after the wait and the driver's own look for it (`slow-banner-no-tool`:
  eleven seconds, no tool script, not recognised). A banner that takes six seconds is found (`very-late-banner`): the capture waits four seconds, then the
  driver looks for up to four and a half more. The engine sends the Global Privacy Control signal and no Do-Not-Track header, so a site that honours only the
  latter cannot be told from one that honours nothing.
