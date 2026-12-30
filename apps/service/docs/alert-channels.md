# Alert channels

Besides the mail, an organisation's alerts can go to Slack, Microsoft Teams, Discord, Telegram, Google Chat and a webhook of
its own. Owners and admins set them up under Settings → Benachrichtigungen, on a plan with alerts (Pro, Agency). A channel is
for every site of the organisation or for one. A new observation, and a check that fails, go to the mail and to every channel,
after the mail; a channel that cannot be reached stops neither the mail nor another channel.

## What is stored, and what is shown

A channel's address (for Telegram the bot token and the chat id) and a webhook's signing secret are sealed with
`lunora/lib/secret-box.ts` (kind `alert-channel`, a per-channel reference as associated data) and are returned to nobody. The
screen shows the host and the last four characters. A webhook's secret is shown once, when the channel is made. Channels are
erased with the site they were made for and with the organisation. Without `DATA_ENCRYPTION_KEY` no channel can be added.

## Where a message may go

| Channel | Destination | Sent from |
| --- | --- | --- |
| Slack | `hooks.slack.com`, under `/services/` or `/triggers/` | the Worker |
| Microsoft Teams | the host of a Workflows webhook: `*.logic.azure.com`, `*.api.powerplatform.com` and the sovereign-cloud variants | the Worker |
| Discord | `discord.com` or `discordapp.com`, under `/api/webhooks/` | the Worker |
| Google Chat | `chat.googleapis.com`, under `/v1/spaces/` | the Worker |
| Telegram | `api.telegram.org`, from a bot token and a chat id | the Worker |
| Webhook | any `https` host | the engine (`POST /deliver`) |

Every address must be `https`, on the default port, with no credentials and no IP literal. A chat provider's allow-list is the
guarantee that a chat alert cannot reach an address of the customer's choosing; as a second layer the Worker resolves the host
over DNS-over-HTTPS and refuses it unless every A and AAAA address is public (private, loopback, link-local, CGNAT, metadata and
IPv4-mapped addresses are not), and a lookup that does not answer is a refusal. The Worker cannot pin the connection to what it
resolved, so a window remains between that check and the send; the allow-list is what keeps it harmless. No redirect is followed
(a 3xx is a failure), the DNS lookups and the send share one deadline of 5 seconds, and the answer's body is never read.

The webhook's host is the customer's, so the Worker does not open the connection: the engine does, through the same guarded
connection as its checks, which resolves the name itself and connects only to the address it checked. The Worker checks the
address when it is saved too. The engine's `POST /deliver` takes the same signature as `POST /check`, and unlike `/check` it is
refused when the engine has no secret.

The hosts and paths are in `lunora/lib/channel-url.ts`, with the provider documentation each comes from.

## Delivery

An alert goes to the mail and to the channels, and each has its own claim on the run: the mail's (`alertedAt`) is given back when nothing
went out so that the queue's retry sends it, the channels' (`channelsAlertedAt`) is taken once and kept. So a mail service that is down
does not silence Slack and Teams, a retry of the mail does not send the channels again, and a retry after a failure on the channel side
does not send the mail again. A failed channel send is not retried; its receipt and the breaker below are the record.

A destination is added once per organisation: a keyed hash of it (HMAC-SHA256 under a key derived from `DATA_ENCRYPTION_KEY`, with the key
id in front) is unique per organisation. A hash made under another key, or before it was keyed, is made again the next time a channel is
added in that organisation.

## Receipts and the breaker

Each send ends in a receipt: `ok` (2xx), `gone` (404, 410: the destination no longer exists), `rejected` (any other 4xx, a
redirect, an address we do not send to) or `unavailable` (5xx, a timeout, no answer). A channel holds one destination, and so
its own count of failed sends in a row: a `gone` counts twice, a delivery starts the count again, and at 10 the channel is turned
off and the owners and admins are mailed once. Turning it back on starts the count again. "Test senden" is a send like any other.

## The webhook

A POST with `Content-Type: application/json` and these headers:

| Header | |
| --- | --- |
| `X-Lanthari-Event` | `findings.new`, `page.changed`, `run.failed` or `alert.test` |
| `X-Lanthari-Delivery` | a unique id for this delivery |
| `X-Lanthari-Signature` | `t=<unix seconds>,v1=<hex>` |

The body:

```json
{
    "changes": [{ "added": [], "addedCount": 0, "after": "Neuer Titel", "before": "Alter Titel", "kind": "title", "page": "https://example.com/leistungen", "removed": [], "removedCount": 0 }],
    "changesUrl": "https://app…/sites/…/changes",
    "event": "findings.new",
    "findings": [{ "page": "https://example.com/impressum", "rule": "legal.imprint", "severity": "high", "title": "…", "url": "https://app…/sites/…/runs/…" }],
    "run": { "id": "…", "url": "https://app…/sites/…/runs/…" },
    "site": { "host": "example.com", "id": "…", "name": "…" },
    "version": 1
}
```

### Changed pages (`page.changed`)

A check also compares what it read of each page with the checks before it, and sends what changed in `changes`, in the same message as the
new observations. A check with changes and no new observation is the event `page.changed` (and `findings` is empty); `changes` is an
array in every event, empty when there is none, and `changesUrl` is the site's "Änderungen" tab, which shows each change with before and
after and a text's diff. A change has a `kind`:

| `kind` | When | `before`, `after` |
| --- | --- | --- |
| `title` | the title was removed or changed | the titles; `after` is empty for a removed one |
| `noindex` | the page was indexable and now says `noindex` in its robots meta tag or `X-Robots-Tag` | the robots directives, comma-separated |
| `canonical` | the canonical address moved or was removed | the addresses |
| `status` | the page answered 2xx and now answers 4xx or 5xx | the status codes |
| `tracking` | a tracking vendor appeared or disappeared | the vendors, comma-separated; `added` and `removed` hold the changed ones |
| `privacy`, `imprint` | the text of the privacy policy or the imprint changed | empty; `added` and `removed` hold at most 50 lines each (cut at 160 characters), `addedCount` and `removedCount` the whole |

A change counts only when the new value differs from the last two the site had, and the first time a page is seen it is no change. A page
a check did not read keeps its last state. Dates like "Stand: …" and the owner's own ignore patterns are left out of a text before it is
compared. The array holds at most 20 changes, and the lines of the texts only while the body stays well inside 128 KB; a change past that
is sent with its counts and no lines. A new field is an addition: `version` stays 1.

`v1` is the HMAC-SHA256, in hex, under the channel's secret, of the text `<t>.<body>`, where the body is the exact bytes received.
Check it, and refuse a `t` more than 5 minutes from your clock:

```js
import { createHmac, timingSafeEqual } from "node:crypto";

const verify = (secret, header, rawBody, nowSeconds = Date.now() / 1000) => {
    const parts = Object.fromEntries(header.split(",").map((part) => part.split("=")));
    const expected = createHmac("sha256", secret).update(`${parts.t}.${rawBody}`).digest("hex");

    return Math.abs(nowSeconds - Number(parts.t)) <= 300 && parts.v1?.length === expected.length && timingSafeEqual(Buffer.from(parts.v1), Buffer.from(expected));
};
```

A change to the body's shape raises `version`; new event names are added without one.

## Development

A development build (`import.meta.env.DEV`) can send chat messages to a local receiver instead: set `ALERT_CHANNEL_TEST_ORIGIN`
in `.dev.vars` (for example `http://127.0.0.1:9391`) and each message goes to that origin, on the path the provider's address
has, with no DNS check. An address outside the provider's hosts is still refused when it is saved. A production build drops the
branch. `tests/integration/alert-channels-live.test.ts` uses it.
