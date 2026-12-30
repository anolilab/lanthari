import { describe, expect, it } from "vitest";

import { findingsMail } from "../../lunora/lib/alert-mail";
import type { AlertChange } from "../../lunora/lib/change-text";
import type { AlertMessage } from "../../lunora/lib/channel-payload";
import { bodyFor, discordBody, googleChatBody, MAX_LISTED_CHANGES, MAX_WEBHOOK_CHANGES, slackBody, teamsBody, telegramBody, webhookBody } from "../../lunora/lib/channel-payload";

const CHANGES_URL = "https://app.example/sites/s1/changes";
const REPORT_URL = "https://app.example/sites/s1/runs/r1";

const change = (over: Partial<AlertChange> = {}): AlertChange => {
    return { added: [], addedCount: 0, after: "Neu", before: "Alt", kind: "title", removed: [], removedCount: 0, url: "https://kunde.example.de/leistungen", ...over };
};

const message = (over: Partial<AlertMessage> = {}): AlertMessage => {
    return { changes: [change()], changesUrl: CHANGES_URL, event: "page.changed", findings: [], host: "kunde.example.de", locale: "de", reportUrl: REPORT_URL, runId: "r1", siteId: "s1", siteName: "Kunde", ...over };
};

/** The most a message may hold: many findings and many changed pages, each with the longest text a site can put in it. */
const worst = (locale: "de" | "en" = "de"): AlertMessage => {
    const long = "x".repeat(5000);

    return message({
        changes: Array.from({ length: 200 }, (_, index) => change({ added: Array.from({ length: 50 }, () => long), addedCount: 400, after: long, before: long, kind: index % 2 === 0 ? "privacy" : "title", removed: Array.from({ length: 50 }, () => long), removedCount: 400, url: long })),
        event: "findings.new",
        findings: Array.from({ length: 500 }, () => ({ page: long, ruleId: long, severity: "high" as const, title: long })),
        locale,
        siteName: long,
    });
};

describe("a change in the chat channels", () => {
    it("is one line per changed page under a heading, with before and after, and a link to the changes", () => {
        const content = (discordBody(message()) as { content: string }).content;

        expect(content).toContain("Kunde: 1 geänderte Seite");
        expect(content).toContain("Geänderte Seiten:");
        expect(content).toContain("https://kunde.example.de/leistungen: Titel: „Alt“ → „Neu“");
        expect(content.endsWith(`Änderungen ansehen: <${CHANGES_URL}>`)).toBe(true);
    });

    it("words the same change in English for an English site", () => {
        const content = (discordBody(message({ locale: "en" })) as { content: string }).content;

        expect(content).toContain("Kunde: 1 changed page");
        expect(content).toContain("title: “Alt” → “Neu”");
        expect(content).toContain("See the changes");
    });

    it("carries a text change as its counts, never its lines: the diff is in the app", () => {
        const text = change({ added: ["Geheim neu"], addedCount: 3, kind: "privacy", removed: ["Geheim alt"], removedCount: 2 });
        const bodies = [discordBody, googleChatBody, slackBody, teamsBody].map((build) => JSON.stringify(build(message({ changes: [text] }))));

        for (const body of bodies) {
            expect(body).toContain("Datenschutzerklärung geändert");
            expect(body).toContain("3 Zeilen neu, 2 entfernt");
            expect(body).not.toContain("Geheim");
        }
    });

    it("lists the new observations first and the changed pages after them when a check has both, with both links", () => {
        const both = message({ event: "findings.new", findings: [{ page: "https://kunde.example.de/", ruleId: "a", severity: "high", title: "Impressum fehlt" }] });
        const content = (discordBody(both) as { content: string }).content;

        expect(content).toContain("Kunde: 1 neue Beobachtung, 1 geänderte Seite");
        expect(content.indexOf("Impressum fehlt")).toBeLessThan(content.indexOf("Geänderte Seiten:"));
        expect(content).toContain(`Bericht öffnen: <${REPORT_URL}>`);
        expect(content.endsWith(`<${CHANGES_URL}>`)).toBe(true);
    });

    it("cuts every channel to its limit and still ends with its link", () => {
        const discord = (discordBody(worst()) as { content: string }).content;
        const chat = (googleChatBody(worst()) as { text: string }).text;
        const telegram = (telegramBody(worst(), "-1") as { text: string }).text;
        const slack = slackBody(worst()) as { blocks: { elements?: { url: string }[]; text?: { text: string } }[] };

        expect(discord.length).toBeLessThanOrEqual(2000);
        expect(discord.endsWith(`<${CHANGES_URL}>`)).toBe(true);
        expect(discord).toContain(`<${REPORT_URL}>`);
        expect(chat.length).toBeLessThanOrEqual(4096);
        expect(chat.endsWith(CHANGES_URL)).toBe(true);
        expect(telegram.length).toBeLessThanOrEqual(4096);
        expect(telegram.endsWith("</a>")).toBe(true);
        expect(telegram).toContain(CHANGES_URL);
        expect(slack.blocks.find((block) => block.text?.text !== undefined && block.elements === undefined && block.text.text.length > 3000)).toBeUndefined();
        expect(slack.blocks.at(-1)?.elements?.map((element) => element.url)).toStrictEqual([REPORT_URL, CHANGES_URL]);
    });

    it("lists at most eight changed pages and counts the rest", () => {
        const many = message({ changes: Array.from({ length: 30 }, (_, index) => change({ url: `https://kunde.example.de/${index}` })) });
        const content = (discordBody(many) as { content: string }).content;

        expect(content.match(/Titel: „/g)).toHaveLength(MAX_LISTED_CHANGES);
        expect(content).toContain("… und 22 weitere");
    });

    it("keeps a Teams card far below its 28 KB", () => {
        expect(JSON.stringify(teamsBody(worst())).length).toBeLessThan(28 * 1024);
        expect(JSON.stringify(teamsBody(worst()))).toContain(CHANGES_URL);
    });

    it("neutralises the markup a site's title could carry in each channel", () => {
        const hostile = message({ changes: [change({ after: "@everyone <b>x</b> *fett* [l](http://evil.test)", before: "<script>alert(1)</script>" })] });
        const discord = (discordBody(hostile) as { content: string }).content;
        const telegram = (telegramBody(hostile, "-1") as { text: string }).text;
        const slack = JSON.stringify(slackBody(hostile));

        expect(discord).not.toContain("@everyone");
        expect(discord).not.toContain("<script>");
        expect(telegram).not.toContain("<script>");
        expect(telegram).not.toContain("<b>x</b>");
        expect(slack).not.toContain("<script>");
        expect((discordBody(hostile) as { allowed_mentions: unknown }).allowed_mentions).toStrictEqual({ parse: [] });
    });

    it("sends a changes-only check as the event page.changed", () => {
        expect((webhookBody(message()) as { event: string }).event).toBe("page.changed");
        expect((bodyFor("slack", message()) as { text: string }).text).toBe("Kunde: 1 geänderte Seite");
    });
});

describe("a change in the webhook", () => {
    it("carries the changes with before and after, and for a text the added and removed lines, and the link to the changes", () => {
        const body = webhookBody(message({ changes: [change({ added: ["neu"], addedCount: 1, kind: "imprint", removed: ["alt"], removedCount: 1 })] })) as { changes: { added: string[]; kind: string; page: string; removed: string[] }[]; changesUrl: string; version: number };

        expect(body.version).toBe(1);
        expect(body.changesUrl).toBe(CHANGES_URL);
        expect(body.changes[0]).toMatchObject({ added: ["neu"], kind: "imprint", page: "https://kunde.example.de/leistungen", removed: ["alt"] });
    });

    it("stays below the engine's 128 KB at the most a check can hold", () => {
        const body = JSON.stringify(webhookBody(worst()));

        expect(body.length).toBeLessThan(128 * 1024);
        expect(JSON.parse(body).changes).toHaveLength(MAX_WEBHOOK_CHANGES);
    });
});

describe("a change in the mail", () => {
    const input = { locale: "de" as const, reportUrl: REPORT_URL, siteName: "Kunde", unsubscribeUrl: "https://app.example/unsubscribe?x" };

    it("is a block of changed pages with before and after, and the text's added and removed lines, and the link", () => {
        const mail = findingsMail({
            ...input,
            changes: [change(), change({ added: ["Wir speichern Ihre IP."], addedCount: 1, kind: "privacy", removed: ["Wir speichern nichts."], removedCount: 1, url: "https://kunde.example.de/datenschutz" })],
            changesUrl: CHANGES_URL,
            findings: [],
        });

        expect(mail.subject).toBe("Kunde: 2 geänderte Seiten");
        expect(mail.text).toContain("Geänderte Seiten:");
        expect(mail.text).toContain("- https://kunde.example.de/leistungen: Titel: „Alt“ → „Neu“");
        expect(mail.text).toContain("  Neu:\n  + Wir speichern Ihre IP.");
        expect(mail.text).toContain("  Entfernt:\n  - Wir speichern nichts.");
        expect(mail.text).toContain(CHANGES_URL);
    });

    it("sits after the new observations when a check has both, in one mail", () => {
        const mail = findingsMail({
            ...input,
            changes: [change()],
            changesUrl: CHANGES_URL,
            findings: [{ group: "technical", key: "k", ruleId: "r", severity: "high", title: "Impressum fehlt" }],
        });

        expect(mail.subject).toBe("Kunde: 1 neue Beobachtung, 1 geänderte Seite");
        expect(mail.text?.indexOf("Impressum fehlt")).toBeLessThan(mail.text?.indexOf("Geänderte Seiten:") ?? 0);
    });

    it("leaves the mail of a check without changes as it was", () => {
        const mail = findingsMail({ ...input, findings: [{ group: "technical", key: "k", ruleId: "r", severity: "high", title: "Impressum fehlt" }] });

        expect(mail.subject).toBe("Kunde: 1 neue Beobachtung");
        expect(mail.text).not.toContain("Geänderte Seiten");
    });

    it("keeps a hostile line of a website to one line", () => {
        const mail = findingsMail({ ...input, changes: [change({ after: "A\nBcc: x@evil.test\n\nB", kind: "title" })], changesUrl: CHANGES_URL, findings: [] });

        expect(mail.text).not.toContain("\nBcc:");
    });
});
