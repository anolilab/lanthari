# Lanthari for AI assistants

Lanthari checks websites from the outside against German rules: cookie banner, imprint and privacy policy, accessibility, shop obligations and technical basics. This plugin connects your AI assistant to your Lanthari account, so it can read the results of your checks and turn them into work.

It holds configuration, one skill and no program code. Nothing in it runs on your computer.

## What you can do

- List the websites of your organisation and the state of their last check.
- Read each finding with where it is, what to change and how to verify it.
- See what changed since the check before.
- Mark a finding as open or fixed, and start a check, when you ask for it.

The skill `lanthari-work-plan` reads the latest check and writes an ordered work plan. Ask for it like this:

> Turn the latest check of my website into a work plan.

## What you need

A Lanthari account with at least one checked website. The first time, your browser opens: sign in, choose the organisation and agree. No key or password goes into a file.

## Install

Step-by-step guides for every assistant: <https://lanthari.de/en/integrations>

Any other MCP client: add `https://lanthari.de/mcp` as a remote server (Streamable HTTP, sign-in with OAuth).

## What it connects to

One address, `https://lanthari.de`: the MCP server at `/mcp`, and the sign-in at `/api/auth`. There is no telemetry in this plugin.

What the assistant reads goes to the assistant's provider: names and addresses of your websites, page addresses, findings with their locations and short excerpts of the source code, and the state and counts of checks. The [privacy policy](https://lanthari.de/en/privacy) says more.

## Limits

- The assistant may do at most what you may do in Lanthari yourself.
- It cannot ignore a finding, call it a false positive, or decide a finding that needs a legal review. A person does that in the app.
- A check runs only for a website whose ownership you have proven.
- Lanthari makes observations and gives no legal advice.

## Disconnect

In Lanthari, open Settings → Account and revoke the program under "Connected programs". Access ends at once.

## Help

<https://lanthari.de/en/support> or support@lanthari.de

## License

FSL-1.1-ALv2, like the rest of the repository this plugin lives in, the logo files included. The license gives no right to use our trademarks, trade names or product names, such as "Lanthari".

## For maintainers

| File                                                                                              | Read by                                                  |
| ------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `.claude-plugin/plugin.json`, `.mcp.json`                                                         | Claude, Claude Code                                      |
| `plugin.json`, `mcp.json`                                                                         | the Agent Plugins format: ChatGPT with Codex, Grok Build |
| `.cursor-plugin/plugin.json`, and `.cursor-plugin/marketplace.json` at the root of the repository | Cursor, Grok Bot                                         |
| `gemini-extension.json` at the root of the repository                                             | Gemini CLI, which reads it only there                    |
| `server.json`                                                                                     | the MCP registry                                         |

Raise the version in all of them together. `apps/service/tests/unit/plugin-files.test.ts` compares them with each other and with the server.
