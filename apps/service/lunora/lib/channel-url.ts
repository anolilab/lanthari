/**
 * Where an alert may be sent, by channel kind. A chat provider's destination is limited to that provider's own hosts, and that
 * allow-list is the hard guarantee that a chat alert cannot reach an internal address; the DNS check in `lib/channel-send.ts` is
 * a second layer. The generic webhook has an arbitrary customer host, so its checks here are syntax only and the engine, which
 * pins the connected address, is what makes it safe (`src/server/engine-deliver.ts`).
 *
 * Hosts, from each provider's own documentation:
 * - Slack: `hooks.slack.com`, under `/services/` (an incoming webhook) or `/triggers/` (a workflow webhook). https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks
 * - Discord: `discord.com` and `discordapp.com`, under `/api/webhooks/`. https://discord.com/developers/docs/resources/webhook
 * - Google Chat: `chat.googleapis.com`, under `/v1/spaces/`. https://developers.google.com/workspace/chat/quickstart/webhooks
 * - Telegram: no address is typed in. The Bot API lives at `api.telegram.org`; the form takes a bot token and a chat id. https://core.telegram.org/bots/api
 * - Teams: Office 365 connector webhooks were retired in May 2026 (https://learn.microsoft.com/microsoftteams/platform/webhooks-and-connectors/how-to/add-incoming-webhook);
 *   a Workflows webhook is a Power Automate trigger URL, and Microsoft lists the hosts of those triggers as `*.logic.azure.com` and
 *   `*.api.powerplatform.com` with the sovereign-cloud variants (https://learn.microsoft.com/power-automate/ip-address-configuration).
 *   Microsoft does not document a path, so the path prefix is the one its trigger URLs carry today
 *   (https://learn.microsoft.com/troubleshoot/power-platform/power-automate/flow-run-issues/triggers-troubleshoot).
 */
import { isIpLiteral } from "./public-address.js";

export const CHANNEL_KINDS = ["discord", "googlechat", "slack", "teams", "telegram", "webhook"] as const;
export type ChannelKind = (typeof CHANNEL_KINDS)[number];

export type UrlProblem = "credentials" | "host" | "invalid" | "ip" | "path" | "port" | "scheme";

/** Hosts a kind may use: an exact name, or a suffix (`.logic.azure.com`) under which any name counts. */
interface HostRule {
    exact?: readonly string[];
    pathPrefix: readonly string[];
    suffix?: readonly string[];
}

/** The rules of the kinds that take an address. Exported so a test can show that a rule, not the shape, does the refusing. */
export const HOST_RULES: Readonly<Record<Exclude<ChannelKind, "telegram" | "webhook">, readonly HostRule[]>> = {
    discord: [{ exact: ["discord.com", "discordapp.com"], pathPrefix: ["/api/webhooks/"] }],
    googlechat: [{ exact: ["chat.googleapis.com"], pathPrefix: ["/v1/spaces/"] }],
    slack: [{ exact: ["hooks.slack.com"], pathPrefix: ["/services/", "/triggers/"] }],
    teams: [
        {
            pathPrefix: ["/workflows/"],
            suffix: [".logic.azure.com", ".logic.azure.us", ".logic.azure.cn"],
        },
        {
            pathPrefix: ["/powerautomate/"],
            suffix: [
                ".api.powerplatform.com",
                ".api.gov.powerplatform.microsoft.us",
                ".api.high.powerplatform.microsoft.us",
                ".api.appsplatform.us",
                ".api.powerplatform.partner.microsoftonline.cn",
            ],
        },
    ],
};

const LOCAL_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home.arpa", ".intranet", ".corp", ".test", ".invalid", ".example"];
const MAX_URL_LENGTH = 2048;

export type UrlResult = { ok: true; url: URL } | { ok: false; problem: UrlProblem };

const hostMatches = (host: string, rule: HostRule): boolean => rule.exact?.includes(host) === true || rule.suffix?.some((suffix) => host.endsWith(suffix) && host.length > suffix.length) === true;

/**
 * The address as an alert destination of `kind`, or why not. https only, the default port, no credentials, no IP literal, and
 * for a chat provider one of its own hosts and paths. A trailing dot (`hooks.slack.com.`) is refused, not trimmed.
 */
export const checkChannelUrl = (kind: Exclude<ChannelKind, "telegram">, input: string, rules: Readonly<Record<string, readonly HostRule[]>> = HOST_RULES): UrlResult => {
    const text = input.trim();

    if (text === "" || text.length > MAX_URL_LENGTH || !URL.canParse(text)) {
        return { ok: false, problem: "invalid" };
    }

    const url = new URL(text);

    if (url.protocol !== "https:") {
        return { ok: false, problem: "scheme" };
    }

    if (url.username !== "" || url.password !== "") {
        return { ok: false, problem: "credentials" };
    }

    if (url.port !== "") {
        return { ok: false, problem: "port" };
    }

    const host = url.hostname.toLowerCase();

    if (isIpLiteral(host)) {
        return { ok: false, problem: "ip" };
    }

    if (kind === "webhook") {
        return host.includes(".") && !host.endsWith(".") && !LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix)) && host !== "localhost" ? { ok: true, url } : { ok: false, problem: "host" };
    }

    const matching = (rules[kind] ?? []).filter((rule) => hostMatches(host, rule));

    if (matching.length === 0) {
        return { ok: false, problem: "host" };
    }

    return matching.some((rule) => rule.pathPrefix.some((prefix) => url.pathname.startsWith(prefix) && url.pathname.length > prefix.length)) ? { ok: true, url } : { ok: false, problem: "path" };
};

/** A bot token as Telegram issues it: the bot's numeric id, a colon and 35 characters. */
export const isTelegramToken = (token: string): boolean => /^\d{5,15}:[\w-]{30,60}$/.test(token);

/** A chat id: a number (negative for groups and channels), or `@name` of a public channel. */
export const isTelegramChat = (chat: string): boolean => /^-?\d{1,20}$/.test(chat) || /^@[A-Za-z]\w{4,31}$/.test(chat);

/** The address Telegram's Bot API takes a message at. The token is a path segment, so it is never shown or logged. */
export const telegramUrl = (token: string): URL => new URL(`https://api.telegram.org/bot${token}/sendMessage`);
