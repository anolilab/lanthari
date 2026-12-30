# Consent banner runner and button classifier

Two small modules the consent checks build on. Neither knows about a browser provider or about the rest of the site
check.

| File        | What it is                                                                                     |
| ----------- | ---------------------------------------------------------------------------------------------- |
| `labels.ts` | `classifyBannerButton(text)` returns `accept`, `reject`, `settings` or `other`.                |
| `driver.ts` | The `BannerDriver` interface and the structural `BannerPage` and `BannerFrame` types it takes. |
| `banner.ts` | `createBannerDriver(options)`: runs the maintained consent-tool rules inside a loaded page.    |

## How it works

Both modules use the `@duckduckgo/autoconsent` package, which maintains rules for hundreds of consent tools and a text
classifier for button labels.

**Classifier.** `classifyBannerButton` asks the package's `classifyButtonTextRegex` and fixes what it gets wrong for German
banners (see the comment at the top of `labels.ts`). An acknowledge-only button ("OK", "Verstanden") is reported as
`other`, as is a button that saves the current selection ("Auswahl speichern"). A button that offers settings and
rejecting at once ("Einstellungen oder Ablehnen") is `settings`, not `reject`.

**Driver.** The package ships a content script for Playwright (`dist/autoconsent.playwright.js`). The script runs in the
page, asks its host for rules and settings, and reports what it finds and does as messages. `banner.ts` is that host:

1. `exposeBinding("autoconsentSendMessage")` once per page, then the script is evaluated in every frame of the page.
2. The script asks for settings (`init`). The driver answers with the full `rules.json` and a configuration that never acts
   by itself (`autoAction: null`), with cosmetic rules, text heuristics and prehiding off.
3. When a rule matches, the script reports `cmpDetected`, and `popupFound` when the rule finds the banner visible.
4. `reject` and `accept` send the script the order `optOut` or `optIn`. It runs the rule and reports `optOutResult` or
   `optInResult`, then `autoconsentDone` with its click count.

`detect`, `reject` and `accept` share one run of the script per page, so they can follow each other. Calls on one page run
one at a time. Every call has a time limit (`detectTimeoutMs`, default 6 s; `actionTimeoutMs`, default 12 s, which
includes finding the banner). A rule waits ten seconds for a button that never shows up, so the default lets that case end
as `rule-failed`; a shorter limit ends it as `timeout`.

After a `timeout` the rule may still be running in the page and may still click, so discard the page instead of using it
for another answer. The driver never takes the result of one order for the answer to the other.

The page is already loaded when the driver is called: the driver does not navigate. A page that reloads when the choice is
clicked is handled when the script reports before the document unloads, which the local tests show. If the document
unloads first, the message is lost and the answer is `timeout` although the click landed.

### Results

- `detect` returns `{ recognised, tool?, visible, reason? }`. `recognised` is true only when a rule matched. `tool` is the
  rule's name in the package. `reason` is set only when the check could not run (`script-blocked`, `unavailable`); then
  `recognised: false` means "not tested", not "no banner".
- `reject` and `accept` return `{ done, clicks?, reason? }` with `reason` one of `not-recognised`, `not-visible`,
  `rule-failed`, `timeout`, `script-blocked`, `unavailable`.
- A page without a banner costs the whole time limit: the package cannot tell "no banner" from "banner not there yet", and
  retries whenever the page's DOM changes. Plan the budget of a check around that.

### Click count and detect-only mode

- **Click count: yes, with limits.** The package reports `totalClicks` with `autoconsentDone`. The driver returns it as
  `clicks`, and it means "click steps the rule ran" in one frame, not clicks that happened and not clicks a visitor needs.
  The package counts a step before it looks for its target, so a step whose button never appeared still counts; a step on
  several elements counts once; a retried click is not counted again; and a rule may skip a layer a visitor would open.
  The counter is cumulative in the document, so `clicks` is returned only for the first order sent to a page: after an
  earlier order, even one that failed or timed out, it is absent. A count is returned only when the rule reported one; the
  driver never invents it. A failed attempt returns no count.
- **Detect-only mode: yes.** `detect` runs the script with orders switched off and changes nothing on the page.
- **A reject may be a dismiss.** When a banner has no reject button, a rule may click "close" or "only necessary". The
  package does not say which, so `done: true` on a reject means "the rule completed", not "the visitor refused tracking".
  Check the effect (cookies, requests) separately.

## Licence

`@duckduckgo/autoconsent` is licensed MPL-2.0. This repository uses it unmodified as a dependency: its rules and script are
read from `node_modules` at run time. Never copy its source or rule files into this repository, and never patch the
installed package: a modified MPL file would have to be published under the same licence. A rule that is missing or wrong
is fixed upstream.

## Updating the dependency

1. Choose a version that is at least two days old (the workspace blocks releases younger than 24 hours, and the package
   publishes almost daily).
2. Set the exact version in `package.json` and run `pnpm install`. Do not use `pnpm add` here: it rewrites
   `pnpm-workspace.yaml` into a catalog entry.
3. Run `CHROMIUM_PATH="<path to a Chrome or Chromium binary>" pnpm test`. The browser tests use two rules by name
   (`cookie-bar-frame`, `cookie-consent-spice`) and the selectors in their rules. If a release removes or changes one, pick
   another rule with a generic name, no `urlPattern`, no `cosmetic` flag and click-only steps, and update the page in
   `banner.test.ts`. Do not paste the rule into the repository.
4. Run the classifier tests. A release that improves the button classifier may make a rule in `labels.ts` redundant:
   remove it only when its test passes without it.

## What could not be done

- **Banners without a rule are not recognised.** The package has a text-based mode that finds banners by wording and clicks
  a button it classifies. It is off: it would click on a guess. A custom banner is reported as `recognised: false`.
- **Cosmetic rules are off.** About 190 rules only hide a banner and store no choice. A banner only they know is reported as
  not recognised instead of as handled.
- **Main world, not an isolated world.** The package's own runner for Chromium runs the script in an isolated world through
  a protocol session, which the structural page type cannot offer. The script runs in the page's world, so the checked
  page can see the binding and send the driver messages. They are parsed against a schema, carry no code that is run, and
  can only change what the driver reports about that page. The page can repeat a request for the rules, so the driver
  answers it once per document; the megabyte of rules is not sent again.
- **Rules that continue on a second page.** The package can describe a rule in stages across page loads. The installed
  version has none. The driver puts the script back into a reloaded page only while a call is running.
- **Closed shadow DOM** is out of reach of the rules; so are banners the rules do not describe.
- **Deployment.** The driver reads `dist/autoconsent.playwright.js` and `rules/rules.json` (about 1.3 MB) from the
  installed package at run time. A serverless bundle has to include both files. Nothing imports this module yet, so the
  build does not show whether they are included.
- **Tested with a local browser only.** The tests start Chrome through `playwright-core` and open synthetic pages from a
  local server. A remote browser reached over CDP exposes the same methods; it has not been tried. The browser tests are
  skipped unless `CHROMIUM_PATH` is set, so a CI run without a browser does not run them.
- **No test for `script-blocked`.** A strict `script-src` policy does not block the script (Playwright evaluates it through
  the debugger). Nothing in the tests makes the main frame refuse it, so that path is covered by reading the code only.
