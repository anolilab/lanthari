<picture>
    <source media="(max-width: 543px)" srcset="docs/images/readme/hero-narrow.webp" />
    <img src="docs/images/readme/hero.webp" width="100%" alt="Your website, seen from outside. Next to it the spirit of the lantern, a black ember with two eyes in its own flame." />
</picture>

# Lanthari

Lanthari opens your website the way a visitor does and writes down what it sees: the cookie banner, the legal pages, accessibility, shop obligations and the technology behind it. Every observation names what was seen and the rule it rests on.

[Check a site](https://lanthari.de/en/check) · [Example report](https://lanthari.de/en/example-report) · [Set it up](#set-it-up) · [Take part](#take-part)

It is made for websites under German and EU rules, for the people who build them and for the agencies that look after them. The site, the app and the reports speak German and English.

## Findings with a basis

A finding says what was observed, on which page, how serious it is and which law or standard it refers to. There is no score, no seal and no verdict. Lanthari makes observations and gives no legal advice.

<picture>
    <source media="(max-width: 543px)" srcset="docs/images/readme/report-narrow.webp" />
    <img src="docs/images/readme/report.webp" width="100%" alt="Two of eleven observations in the report of an example website. High: a request was sent to www.googletagmanager.com before a choice was made in the banner, basis section 25 TDDDG. Medium: the privacy policy does not mention Matomo, basis article 13 GDPR." />
</picture>

## Before anyone clicks

A real browser loads the page and leaves the banner alone. What goes out at that point goes out for every visitor. Then the check chooses “Reject” and, in a fresh visit, “Accept all”, and compares what each choice changes.

<picture>
    <source media="(max-width: 543px)" srcset="docs/images/readme/consent-narrow.webp" />
    <img src="docs/images/readme/consent.webp" width="100%" alt="0 clicks in the banner, and three requests are already out: to Google Tag Manager, Google Fonts and Matomo. The cookie banner is still waiting for a choice." />
</picture>

## Five groups

The rules are plain code in this repository, each with its source. When a law or a standard changes, the [ruleset log](https://lanthari.de/en/ruleset-changes) says what changed and when.

<picture>
    <source media="(max-width: 543px)" srcset="docs/images/readme/groups-narrow.webp" />
    <img src="docs/images/readme/groups.webp" width="100%" alt="The five groups with an example each. Consent: Reject sits one layer deeper than Accept all. Imprint and privacy: the policy does not name a service the page loads. Accessibility: three images have no text alternative. Shop obligations: the order button says Weiter. Search and tech: the sitemap lists four addresses that answer with 404." />
</picture>

## Every check, compared

With an account and a confirmed domain, Lanthari checks on a schedule and compares each run with the one before. You see what is new, what stayed and what you fixed. Runs with a changed ruleset are marked, so a new rule does not look like a new mistake.

<picture>
    <source media="(max-width: 543px)" srcset="docs/images/readme/history-narrow.webp" />
    <img src="docs/images/readme/history.webp" width="100%" alt="Runs of an example website as stacks of squares. Each run shows which findings are new, which are unchanged and which were fixed since the run before." />
</picture>

## A work plan for your coding agent

Lanthari has an MCP server. Your assistant reads the latest check, turns it into an ordered plan and says how to verify each step. It works with Claude, ChatGPT, Cursor, Gemini and [others](https://lanthari.de/en/integrations).

<picture>
    <source media="(max-width: 543px)" srcset="docs/images/readme/agent-narrow.webp" />
    <img src="docs/images/readme/agent.webp" width="100%" alt="The request: turn the latest check of my website into a work plan. The answer has three steps, each with a way to verify it: load Google Tag Manager only after the choice, name Matomo in the privacy policy, give three product images a text alternative." />
</picture>

## Also in Lanthari

- Organisations with roles, client labels and a read-only area for clients
- Reports as a link, as PDF, JSON and CSV
- Alerts by mail, in chat and to your own signed webhook
- An HTTP API for your pipeline
- Checks behind a login, with a test account you provide

Some of these belong to the paid plans, which are not on sale yet. The free check needs no account.

## Take part

- [Contributing](.github/CONTRIBUTING.md) explains what a pull request needs, and the [agreement](CONTRIBUTOR_AGREEMENT.md) every contribution comes under.
- [Security](.github/SECURITY.md) says how to report a vulnerability in private.
- For help with your account or a report, write to <support@lanthari.de> or see the [support page](https://lanthari.de/en/support).

## Set it up

You need Node 24 and pnpm. This starts the check engine on port 8090 and the app on <http://localhost:5173>:

```bash
pnpm install
pnpm service:setup   # writes apps/service/.dev.vars with fresh secrets
pnpm service:dev
pnpm service:seed    # in a second terminal: demo organisations, sites and logins
```

The [service README](apps/service/README.md) describes the demo logins, mail capture, the engine settings and the deployment to Cloudflare.

<details>
<summary><strong>Layout, checks and git hooks</strong></summary>

### Layout

| Path                 | What it is                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `src/lib/site-check` | The engine: the rules, the scan, the browser steps and the report model                    |
| `src/server`         | The engine over HTTP (`/check`, `/login-test`), answering only requests the service signed |
| `src/cli`            | Command-line entry points: the rule counts and local checks                                |
| `src/lib/public-url` | The address guards the engine shares                                                       |
| `apps/service`       | The service on Lunora: organisations, sites, runs, reports, alerts, billing                |
| `apps/studio`        | The maintainers' view of the service's data                                                |
| `plugins/lanthari`   | The plugin that connects AI assistants to an account                                       |
| `docs/brand`         | The source of the pictures on this page, drawn by `node scripts/readme-pictures.mjs`       |

### Checks

| Purpose                              | Command                                                       |
| ------------------------------------ | ------------------------------------------------------------- |
| Engine typecheck and tests           | `pnpm typecheck && pnpm test`                                 |
| Service codegen, typecheck and tests | `pnpm service:test` and `pnpm --filter service run typecheck` |
| Service build                        | `pnpm service:build`                                          |
| Unused files, exports and packages   | `pnpm knip` (after the service `codegen`)                     |
| Integration suite, offline           | `ENGINE_BROWSER=0 pnpm service:test:e2e`                      |

#### Running the checks with vis

CI runs the same checks through [vis](https://github.com/visulima/vis), which caches each target and runs the service's `codegen` before its typecheck, tests and build. The targets are declared in `project.json` and `apps/service/project.json`; the `package.json` scripts stay plain commands. Use `pnpm exec vis`, because macOS ships an unrelated `/usr/bin/vis`.

| Purpose                                      | Command                                                    |
| -------------------------------------------- | ---------------------------------------------------------- |
| Typecheck, test and build everything         | `pnpm exec vis run typecheck`, `test`, `build`             |
| One project                                  | `pnpm exec vis run test -p service` (or `-p lanthari`)     |
| Why a task missed the cache                  | `pnpm exec vis cache why service:build`                    |
| Secret scan against `.secrets-baseline.json` | `pnpm exec vis secrets` (`--update-baseline` after review) |
| Known vulnerabilities (needs network)        | `pnpm exec vis audit`                                      |
| Repository rules (`scripts/repo-rules`)      | `pnpm repo-rules`                                          |
| Linter (oxlint, type-aware)                  | `pnpm lint:oxlint`                                         |

The engine `test` target leaves out the browser suites, as CI does; `pnpm test` still runs them. `.mcp.json` registers the read-only vis MCP server for agents.

#### Git hooks

The pre-commit hook in `.vis/hooks/pre-commit` formats the staged files with Prettier (`vis staged`, configured in `vis.config.ts`) and then scans them for secrets against `.secrets-baseline.json`. A fresh clone gets it with `pnpm exec vis hook install`, which sets `core.hooksPath` to `.vis/hooks/_` for every worktree of that clone; it is not installed automatically. Prettier rewrites each staged file in full, so a commit that touches an old file also reformats it to the current print width. Skip the hook for one commit with `git commit --no-verify`.

</details>

## License

Lanthari is source-available under the [Functional Source License](LICENSE.md) (FSL-1.1-ALv2). You may use, change and share it for any purpose except offering a competing product or service. Two years after its release, each version becomes available under the Apache License 2.0. The license gives no right to use the name “Lanthari” or its logo.

Code and data from other projects keep their own licenses: see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

Made by [Anolilab](https://anolilab.com). You can support the work through [GitHub Sponsors](https://github.com/sponsors/prisis).
