/**
 * What an alert looks like in each channel. German or English by the site's language. A finding's title and page come from a
 * checked website, so they are data: control characters are dropped, every text is cut, and each provider's own markup is
 * neutralised (no mention, link or tag can come out of a site's text). Each body stays inside its provider's limit.
 */
import { SEVERITY } from "./alert-mail.js";
import type { AlertChange } from "./change-text.js";
import { CHANGES_HEADING, describeChange } from "./change-text.js";
import type { Severity } from "./findings.js";
import type { ChannelKind } from "./channel-url.js";

/** `page.changed` is a check that found changed pages and no new observation; a check with both is `findings.new`, and carries `changes` too. */
export type AlertEvent = "alert.test" | "findings.new" | "page.changed" | "run.failed";

export interface AlertFinding {
    page?: string | undefined;
    ruleId: string;
    severity: Severity;
    title: string;
}

export interface AlertMessage {
    /** The pages that changed between this check and the one before (`lib/change-watch.ts`). */
    changes?: readonly AlertChange[];
    /** The site's "Änderungen" tab in the app. */
    changesUrl?: string;
    event: AlertEvent;
    findings: readonly AlertFinding[];
    host: string;
    locale: "de" | "en";
    /** The page of this check in the app. */
    reportUrl: string;
    runId: string;
    siteId: string;
    siteName: string;
}

/** The most findings a message lists; the rest is a count and the link. */
export const MAX_LISTED = 10;
/** The most changed pages a chat message lists, one line each; the diff of a text is in the app. */
export const MAX_LISTED_CHANGES = 8;
const MAX_TITLE = 160;
const MAX_PAGE = 120;
const MAX_CHANGE = 200;
const DISCORD_LIMIT = 2000;
const TELEGRAM_LIMIT = 4096;
const GOOGLE_CHAT_LIMIT = 4096;

/** A text from a website as one short line: no control characters, no line breaks, cut. */
const line = (value: string, max: number): string =>
    value.replaceAll(/[\p{Cc}\u2028\u2029]+/gu, " ").replaceAll(/\s+/g, " ").trim().slice(0, max);

const escapeSlack = (value: string): string => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const escapeHtml = (value: string): string => escapeSlack(value).replaceAll('"', "&quot;");
/** Discord renders Markdown and turns `@` into a mention: backslash the markup, and break up the `@`. */
const escapeDiscord = (value: string): string => value.replaceAll(/([\\*_~`|>#[\]()])/g, "\\$1").replaceAll("@", "@​");
/** Teams and Google Chat render a few Markdown forms and bare links: defuse the ones a title could use. */
const escapeMarkdown = (value: string): string => value.replaceAll(/([\\*_~`[\]()<>])/g, "\\$1");
const escapeGoogleChat = (value: string): string => value.replaceAll(/[*_~`<>]/g, "'");

interface Words {
    changed: (count: number) => string;
    failedDetail: string;
    failedHeadline: string;
    findings: (count: number) => string;
    more: (count: number) => string;
    open: string;
    openChanges: string;
    testDetail: string;
    testHeadline: string;
}

const WORDS: Readonly<Record<"de" | "en", Words>> = {
    de: {
        changed: (count) => (count === 1 ? "1 geänderte Seite" : `${count} geänderte Seiten`),
        failedDetail: "Die Prüfung konnte nicht abgeschlossen werden. Wir versuchen es beim nächsten Termin erneut.",
        failedHeadline: "Die Prüfung ist fehlgeschlagen",
        findings: (count) => (count === 1 ? "1 neue Beobachtung" : `${count} neue Beobachtungen`),
        more: (count) => `… und ${count} weitere`,
        open: "Bericht öffnen",
        openChanges: "Änderungen ansehen",
        testDetail: "Das ist eine Testnachricht. Die Verbindung steht, Meldungen dieser Website kommen hier an.",
        testHeadline: "Testnachricht",
    },
    en: {
        changed: (count) => (count === 1 ? "1 changed page" : `${count} changed pages`),
        failedDetail: "The check could not be completed. We will try again at the next scheduled time.",
        failedHeadline: "the check failed",
        findings: (count) => (count === 1 ? "1 new observation" : `${count} new observations`),
        more: (count) => `… and ${count} more`,
        open: "Open the report",
        openChanges: "See the changes",
        testDetail: "This is a test message. The connection works; alerts for this site will arrive here.",
        testHeadline: "test message",
    },
};

interface Parts {
    /** One line per changed page, and how many more there are. */
    changeItems: string[];
    changeMore: string | undefined;
    /** A sentence under the headline, for the events that list no findings. */
    detail: string | undefined;
    headline: string;
    /** One line per listed finding, severity first. */
    items: string[];
    /** The links the message ends with: the report, and the changes when there are any. Never cut. */
    links: { label: string; url: string }[];
    more: string | undefined;
}

const partsOf = (message: AlertMessage): Parts => {
    const words = WORDS[message.locale];
    const site = line(message.siteName, 80) || message.host;
    const shown = message.findings.slice(0, MAX_LISTED);
    const items = shown.map((finding) => {
        const page = finding.page === undefined ? "" : ` (${line(finding.page, MAX_PAGE)})`;

        return `[${SEVERITY[message.locale][finding.severity]}] ${line(finding.title, MAX_TITLE)}${page}`;
    });
    const more = message.findings.length > shown.length ? words.more(message.findings.length - shown.length) : undefined;
    const changes = message.changes ?? [];
    const changeItems = changes.slice(0, MAX_LISTED_CHANGES).map((change) => `${line(change.url, 80)}: ${line(describeChange(change, message.locale), MAX_CHANGE)}`);
    const changeMore = changes.length > MAX_LISTED_CHANGES ? words.more(changes.length - MAX_LISTED_CHANGES) : undefined;
    const changesLink = message.changesUrl === undefined || changes.length === 0 ? [] : [{ label: words.openChanges, url: message.changesUrl }];
    const base = { changeItems, changeMore };

    if (message.event === "findings.new") {
        const count = changes.length === 0 ? "" : `, ${words.changed(changes.length)}`;

        return { ...base, detail: undefined, headline: `${site}: ${words.findings(message.findings.length)}${count}`, items, links: [{ label: words.open, url: message.reportUrl }, ...changesLink], more };
    }

    if (message.event === "page.changed") {
        return { ...base, detail: undefined, headline: `${site}: ${words.changed(changes.length)}`, items: [], links: changesLink.length === 0 ? [{ label: words.open, url: message.reportUrl }] : changesLink, more: undefined };
    }

    return message.event === "run.failed"
        ? { ...base, detail: words.failedDetail, headline: `${site}: ${words.failedHeadline}`, items: [], links: [{ label: words.open, url: message.reportUrl }], more: undefined }
        : { ...base, detail: words.testDetail, headline: `${site}: ${words.testHeadline}`, items: [], links: [{ label: words.open, url: message.reportUrl }], more: undefined };
};

/** The lines a message lists between its headline and its links, each already escaped by `escape`: the findings, then the changed pages under their heading. */
const bodyLines = (parts: Parts, locale: "de" | "en", escape: (value: string) => string, bullet: string): string[] => [
    ...(parts.detail === undefined ? [] : [escape(parts.detail)]),
    ...parts.items.map((item) => `${bullet}${escape(item)}`),
    ...(parts.more === undefined ? [] : [escape(parts.more)]),
    ...(parts.changeItems.length === 0 ? [] : [escape(`${CHANGES_HEADING[locale]}:`), ...parts.changeItems.map((item) => `${bullet}${escape(item)}`)]),
    ...(parts.changeMore === undefined ? [] : [escape(parts.changeMore)]),
];

/**
 * Cuts a text at a limit on a line boundary, so a body never ends mid-entity. `tail` is what must not be cut (the links): it is
 * reserved first and always ends the text, and what is left of the limit is for the lines before it.
 */
const fit = (lines: readonly string[], limit: number, tail: readonly string[] = []): string => {
    const kept: string[] = [];
    let size = tail.reduce((sum, entry) => sum + entry.length + 1, 0);

    for (const entry of lines) {
        if (size + entry.length + 1 > limit) {
            break;
        }

        kept.push(entry);
        size += entry.length + 1;
    }

    return [...kept, ...tail].join("\n");
};

/** Slack: Block Kit. A header, one section of the findings and changed pages (3,000 characters at most), and the buttons. */
export const slackBody = (message: AlertMessage): unknown => {
    const parts = partsOf(message);
    const list = fit(bodyLines(parts, message.locale, escapeSlack, "• "), 2900);

    return {
        blocks: [
            { text: { text: line(parts.headline, 150), type: "plain_text" }, type: "header" },
            ...(list === "" ? [] : [{ text: { text: list, type: "mrkdwn" }, type: "section" }]),
            { elements: parts.links.map((link) => ({ text: { text: link.label, type: "plain_text" }, type: "button", url: link.url })), type: "actions" },
        ],
        // The text a notification and a screen reader show where blocks are not.
        text: line(parts.headline, 300),
    };
};

/**
 * Teams: an Adaptive Card in a message, which is what a Workflows webhook takes (`type: "message"`, the card in `attachments`;
 * https://learn.microsoft.com/microsoftteams/platform/webhooks-and-connectors/how-to/add-incoming-webhook). `Action.Submit` is not
 * supported there, so the one action is `Action.OpenUrl`. A card is limited to 28 KB; this one is far below.
 */
export const teamsBody = (message: AlertMessage): unknown => {
    const parts = partsOf(message);

    return {
        attachments: [
            {
                content: {
                    $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
                    actions: parts.links.map((link) => ({ title: link.label, type: "Action.OpenUrl", url: link.url })),
                    body: [
                        { size: "Medium", text: escapeMarkdown(line(parts.headline, 200)), type: "TextBlock", weight: "Bolder", wrap: true },
                        ...(parts.detail === undefined ? [] : [{ text: escapeMarkdown(parts.detail), type: "TextBlock", wrap: true }]),
                        ...parts.items.map((item) => ({ spacing: "Small", text: escapeMarkdown(item), type: "TextBlock", wrap: true })),
                        ...(parts.more === undefined ? [] : [{ isSubtle: true, text: escapeMarkdown(parts.more), type: "TextBlock" }]),
                        ...(parts.changeItems.length === 0 ? [] : [{ text: escapeMarkdown(`${CHANGES_HEADING[message.locale]}:`), type: "TextBlock", weight: "Bolder", wrap: true }]),
                        ...parts.changeItems.map((item) => ({ spacing: "Small", text: escapeMarkdown(item), type: "TextBlock", wrap: true })),
                        ...(parts.changeMore === undefined ? [] : [{ isSubtle: true, text: escapeMarkdown(parts.changeMore), type: "TextBlock" }]),
                    ],
                    type: "AdaptiveCard",
                    version: "1.2",
                },
                contentType: "application/vnd.microsoft.card.adaptive",
                contentUrl: null,
            },
        ],
        type: "message",
    };
};

/** Discord: `content`, at most 2,000 characters, with mentions switched off. The links are the last lines and are never cut. */
export const discordBody = (message: AlertMessage): unknown => {
    const parts = partsOf(message);
    const lines = [`**${escapeDiscord(line(parts.headline, 200))}**`, ...bodyLines(parts, message.locale, escapeDiscord, "• ")];

    return { allowed_mentions: { parse: [] }, content: fit(lines, DISCORD_LIMIT, parts.links.map((link) => `${link.label}: <${link.url}>`)) };
};

/** Google Chat: a text message. Its `*bold*` is the only markup used; `<` and `>` in a title would make a link. */
export const googleChatBody = (message: AlertMessage): unknown => {
    const parts = partsOf(message);
    const lines = [`*${escapeGoogleChat(line(parts.headline, 200))}*`, ...bodyLines(parts, message.locale, escapeGoogleChat, "• ")];

    return { text: fit(lines, GOOGLE_CHAT_LIMIT, parts.links.map((link) => `${link.label}: ${link.url}`)) };
};

/** Telegram: `sendMessage` with HTML, which needs only `&`, `<` and `>` escaped; the preview is off. */
export const telegramBody = (message: AlertMessage, chatId: string): unknown => {
    const parts = partsOf(message);
    const lines = [`<b>${escapeHtml(line(parts.headline, 200))}</b>`, ...bodyLines(parts, message.locale, escapeHtml, "• ")];

    return {
        chat_id: chatId,
        link_preview_options: { is_disabled: true },
        parse_mode: "HTML",
        text: fit(lines, TELEGRAM_LIMIT, parts.links.map((link) => `<a href="${escapeHtml(link.url)}">${escapeHtml(link.label)}</a>`)),
    };
};

/** Bounds of the webhook's body: with these, the largest body stays far below the engine's cap (128 KB), so a healthy endpoint is never counted as failing for a body too large. */
export const MAX_WEBHOOK_FINDINGS = 100;
export const MAX_WEBHOOK_CHANGES = 20;
const MAX_WEBHOOK_TEXT = 300;
const MAX_WEBHOOK_DIFF_LINE = 160;
const MAX_WEBHOOK_DIFF_LINES = 50;

const MAX_WEBHOOK_CHANGE_TEXT = 200;
/** The characters of JSON the lines of changed texts may take in all; a change past it is sent without them, with its counts. */
const WEBHOOK_DIFF_BUDGET = 24_000;

/** The changed pages of a webhook: each with its before and after, and, while the budget lasts, the lines that were added and removed. */
const webhookChanges = (changes: readonly AlertChange[]): unknown[] => {
    let budget = WEBHOOK_DIFF_BUDGET;

    return changes.slice(0, MAX_WEBHOOK_CHANGES).map((change) => {
        const entry = (isLinesKept: boolean) => {
            return {
                added: isLinesKept ? change.added.slice(0, MAX_WEBHOOK_DIFF_LINES).map((item) => line(item, MAX_WEBHOOK_DIFF_LINE)) : [],
                addedCount: change.addedCount,
                after: line(change.after, MAX_WEBHOOK_CHANGE_TEXT),
                before: line(change.before, MAX_WEBHOOK_CHANGE_TEXT),
                kind: change.kind,
                page: line(change.url, MAX_WEBHOOK_TEXT),
                removed: isLinesKept ? change.removed.slice(0, MAX_WEBHOOK_DIFF_LINES).map((item) => line(item, MAX_WEBHOOK_DIFF_LINE)) : [],
                removedCount: change.removedCount,
            };
        };
        const full = entry(true);
        const lines = JSON.stringify(full).length - JSON.stringify(entry(false)).length;

        if (lines > budget) {
            return entry(false);
        }

        budget -= lines;

        return full;
    });
};

/** The generic webhook: JSON with a version, the event, the site, the run and the findings (all of them, up to the check's own cap). */
export const webhookBody = (message: AlertMessage): unknown => ({
    changes: webhookChanges(message.changes ?? []),
    changesUrl: message.changesUrl ?? null,
    event: message.event,
    findings: message.findings.slice(0, MAX_WEBHOOK_FINDINGS).map((finding) => ({ page: finding.page === undefined ? null : line(finding.page, MAX_WEBHOOK_TEXT), rule: line(finding.ruleId, 100), severity: finding.severity, title: line(finding.title, MAX_WEBHOOK_TEXT), url: message.reportUrl })),
    run: { id: message.runId, url: message.reportUrl },
    site: { host: message.host, id: message.siteId, name: line(message.siteName, 120) },
    version: 1,
});

/** The body a channel of `kind` is sent. `telegram` also needs the chat id. */
export const bodyFor = (kind: ChannelKind, message: AlertMessage, chatId = ""): unknown => {
    switch (kind) {
        case "discord": {
            return discordBody(message);
        }
        case "googlechat": {
            return googleChatBody(message);
        }
        case "slack": {
            return slackBody(message);
        }
        case "teams": {
            return teamsBody(message);
        }
        case "telegram": {
            return telegramBody(message, chatId);
        }
        case "webhook": {
            return webhookBody(message);
        }
    }
};
