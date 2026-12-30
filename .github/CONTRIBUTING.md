# Contributing

Thanks for helping. This page covers what a pull request needs before it can merge.

## Before you open a pull request

- Open an issue first for anything larger than a small fix, so the direction is agreed before you write it.
- Keep one behaviour per pull request.
- Use a conventional commit for the pull request title, in plain language, for example `fix(engine): a redirect loop no longer stalls the scan`. The `semantic-pull-request` check enforces it.
- Run the checks that apply to what you changed:

| Purpose                              | Command                                                       |
| ------------------------------------ | ------------------------------------------------------------- |
| Engine typecheck and tests           | `pnpm typecheck && pnpm test`                                 |
| Service codegen, typecheck and tests | `pnpm service:test` and `pnpm --filter service run typecheck` |
| Formatting                           | `pnpm lint:prettier`                                          |

The [README](../README.md) explains the local setup.

## Contributor License Agreement

The project is licensed under the [Functional Source License](../LICENSE.md) (FSL-1.1-ALv2). Every contribution comes under the [Contributor License Agreement](../CONTRIBUTOR_AGREEMENT.md). In short:

- You keep the copyright in your work and can use it anywhere else.
- The maintainer may use it in the project, in the hosted service and under other licenses, including commercial ones.
- You confirm that you are allowed to submit it, and you name what comes from someone else.

You agree by leaving the confirmation sentence of the [pull request template](PULL_REQUEST_TEMPLATE.md) in your description. The `CLA` check fails, and comments with the exact text, until it is there. Maintainers and bots are exempt.
