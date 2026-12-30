import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { channelOffMail, failedMail, findingsMail, loginPausedMail } from "../../lunora/lib/alert-mail";
import { clientReportMail } from "../../lunora/lib/client-report-mail";
import { deleteAccountMail, invitationMail, ownershipMail, resetMail, verificationMail } from "../../lunora/lib/account-mail";
import { downgradeMail } from "../../lunora/lib/downgrade-notice";
import { pastDueMail } from "../../lunora/lib/past-due-notice";
import { resultFailedMail, resultMail } from "../../lunora/lib/result-mail";
import { trialMail } from "../../lunora/lib/trial-notice";
import { COLOR } from "../../src/mail/tokens";

const REPORT = "https://lanthari.de/r/9f3c2a71-0c4e-4b8e-a1d2-7a52b0c1f6de";
const VERIFY = "https://lanthari.de/api/auth/verify-email?token=eyJhbGciOiJIUzI1NiJ9.eyJlbWFpbCI6ImFAYi5kZSJ9.4f1c&callbackURL=%2Fdashboard"; // secret-scanner:allow -- a made-up verification token for the test, no credential.
const finding = (key: string, severity: "high" | "low" | "medium", title: string) => ({ group: "g", key, ruleId: key, severity, title });
const FINDINGS = [
    finding("a", "high", "Die Datenschutzerklärung nennt den Verantwortlichen nicht"),
    finding("b", "high", "Ein Skript lädt Schriftarten von einem Server außerhalb der EU"),
    finding("c", "medium", "Das Formular „Kontakt“ hat kein Feld mit sichtbarer Beschriftung"),
    finding("d", "low", "Der Titel der Seite „Preise“ ist doppelt vergeben"),
];
const CHANGE = (url: string, kind: "tracking" | "privacy", added: string[], removed: string[]) => ({ added, addedCount: added.length, after: "", before: "", kind, removed, removedCount: removed.length, url });
const ALERT = { locale: "de", reportUrl: REPORT, siteName: "example.de", unsubscribeUrl: "https://lanthari.de/unsubscribe/1a2b3c" } as const;
const ORG = { billingUrl: "https://lanthari.de/settings/billing", organizationName: "Muster GmbH" };

/** One of each kind of mail, built by the real builders with made-up data. */
const MAILS = [
    ["verification", verificationMail("de", VERIFY)],
    ["reset", resetMail("en", VERIFY)],
    ["invitation", invitationMail("en", { link: "https://lanthari.de/accept-invitation/5d1e9c", organization: "Agentur Nord", role: "member", who: "Alex" })],
    ["deletion", deleteAccountMail("de", { deleted: ["Muster GmbH"], exportUrl: "https://lanthari.de/settings/data#export", handedOver: [{ organization: "Agentur Nord", successor: "Alex" }], url: VERIFY })],
    ["ownership", ownershipMail("en", { organization: "Agentur Nord", url: "https://lanthari.de/dashboard" })],
    ["alert", findingsMail({ ...ALERT, findings: FINDINGS, firstRead: new Set(["d"]) })],
    [
        "alert-changes",
        findingsMail({
            ...ALERT,
            changes: [CHANGE("https://example.de/datenschutz", "privacy", ["Wir verwenden Matomo zur Reichweitenmessung."], ["Wir verwenden keine Cookies."]), CHANGE("https://example.de/", "tracking", ["Meta Pixel", "Google Tag Manager"], [])],
            changesUrl: "https://lanthari.de/sites/s1/changes",
            findings: [],
        }),
    ],
    ["alert-english", findingsMail({ ...ALERT, findings: FINDINGS.slice(0, 2), locale: "en" })],
    ["run-failed", failedMail(ALERT)],
    ["check-result", resultMail({ ...ALERT, change: { fixed: 1, fresh: 2, freshOnFirstRead: 1 }, counts: { high: 2, low: 1, medium: 1 } })],
    ["check-result-english", resultMail({ ...ALERT, change: "rules", counts: { high: 2, low: 1, medium: 1 }, locale: "en" })],
    ["check-result-failed", resultFailedMail(ALERT)],
    ["downgrade", downgradeMail({ changedAt: Date.UTC(2026, 11, 1), exportUrl: "https://lanthari.de/settings/data", from: "agency", loginsErased: 1, organizationName: "Muster GmbH", paused: 3, to: "free" })],
    ["trial", trialMail("de", "last-day", { ...ORG, endsAt: Date.UTC(2026, 11, 15, 8), paidPlansOnSale: true })],
    ["trial-english", trialMail("en", "day-11", { ...ORG, endsAt: Date.UTC(2026, 11, 15, 8), paidPlansOnSale: false })],
    ["past-due", pastDueMail({ ...ORG, graceEndsAt: Date.UTC(2027, 0, 3), hasLogins: true, planName: "Pro" })],
    ["channel-off", channelOffMail({ host: "hooks.slack.com", kind: "slack", organizationName: "Muster GmbH", settingsUrl: "https://lanthari.de/settings/notifications" })],
    ["login-paused", loginPausedMail({ host: "example.de", organizationName: "Muster GmbH", settingsUrl: "https://lanthari.de/sites/s1?tab=settings" })],
    [
        "monthly-report",
        clientReportMail({
            agencyName: "Studio Nord",
            change: { fixed: 3, fresh: 1 },
            counts: { high: 2, low: 1, medium: 1 },
            locale: "de",
            month: "2026-12",
            open: FINDINGS.map((entry) => ({ severity: entry.severity, title: entry.title })),
            reportUrl: REPORT,
            siteName: "example.de",
            unsubscribeUrl: "https://lanthari.de/unsubscribe/9z8y7x",
        }),
    ],
] as const;

describe("the mail design", () => {
    it.each(MAILS.map(([id, mail]) => [id, mail] as const))("%s has a complete HTML body next to its text, with nothing remote and nothing active", (_id, mail) => {
        const html = mail.html ?? "";

        expect(html.startsWith("<!doctype html>")).toBe(true);
        expect(html).toMatch(/<html lang="(de|en)">/u);
        expect(html).not.toMatch(/<script|<link|<iframe|@import|url\(/iu);
        // The one image is the service's own mark on its own domain: no other provider, no counting pixel.
        expect([...html.matchAll(/<img[^>]*src="([^"]*)"/gu)].map((match) => match[1])).toSatisfy((sources: (string | undefined)[]) => sources.every((source) => source === "https://lanthari.de/mail-logo.png"));
        expect(html).not.toMatch(/ on[a-z]+=/iu);
        expect(mail.text.length).toBeGreaterThan(20);
    });

    it("wears the colours of the site's theme and none of the old garnet", () => {
        const theme = readFileSync(fileURLToPath(new URL("../../src/styles/lanthari-theme.css", import.meta.url)), "utf8");
        const token = (name: string): string | undefined => new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6});`, "u").exec(theme)?.[1];

        expect(COLOR.canvas).toBe(token("neutral"));
        expect(COLOR.sheet).toBe(token("surface"));
        expect(COLOR.ink).toBe(token("on-surface"));
        expect(COLOR.ink).toBe(token("primary"));
        expect(COLOR.secondary).toBe(token("text-secondary"));
        expect(COLOR.inverseMuted).toBe(token("text-on-inverse-secondary"));
        expect(COLOR.rule).toBe(token("rule"));
        expect(COLOR.tint).toBe(token("tint"));

        for (const [id, mail] of MAILS) {
            expect(mail.html, id).not.toMatch(/b8283f|7a1027|fdf5f6|f0d9dc|fbe6e8|Zen Old Mincho|Georgia/iu);
        }
    });

    it("marks the English half of a two-language mail as English", () => {
        for (const id of ["past-due", "channel-off", "login-paused"]) {
            const html = MAILS.find(([name]) => name === id)?.[1].html ?? "";

            expect(html, id).toContain('<html lang="de">');
            expect(html, id).toContain('<div lang="en">');
        }
    });

    it("names a severity by a shape and a word", () => {
        const html = MAILS.find(([id]) => id === "alert")?.[1].html ?? "";

        expect(html).toContain("▲");
        expect(html).toContain("hoch");
        expect(html).toContain("◆");
        expect(html).toContain("○");
    });

    it("keeps every address of the text in the HTML", () => {
        for (const [id, mail] of MAILS) {
            for (const found of mail.text.match(/https:\/\/\S+/gu) ?? []) {
                const url = found.replace(/[:,.)]+$/u, "");

                expect(mail.html, `${id}: ${url}`).toContain(url.replaceAll("&", "&amp;"));
            }
        }
    });

    it("draws the agency's name and none of the service's for a client's monthly report", () => {
        const html = MAILS.find(([id]) => id === "monthly-report")?.[1].html ?? "";

        expect(html).toContain("Studio Nord");
        expect(html).not.toContain("<img");
        expect(html).not.toContain("Lanthari");
        expect(html).not.toContain("legal-notice");
    });

    it("carries nothing of the service's when the agency set a logo but no name", () => {
        const base = { change: undefined, counts: { high: 0, low: 0, medium: 0 }, locale: "de", month: "2026-12", open: [], reportUrl: undefined, siteName: "example.de", unsubscribeUrl: "https://lanthari.de/unsubscribe/x" } as const;
        const logoOnly = clientReportMail({ ...base, agencyName: null, unbranded: true }).html ?? "";
        const own = clientReportMail({ ...base, agencyName: null }).html ?? "";

        expect(logoOnly).not.toMatch(/Lanthari|legal-notice|privacy|<img/u);
        expect(own).toContain("Lanthari");
    });

    it("escapes what a customer's site put into a mail", () => {
        const html = findingsMail({ ...ALERT, findings: [finding("x", "high", '<script>alert("x")</script> & <b>')] }).html ?? "";

        expect(html).not.toContain("<script>alert");
        expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &lt;b&gt;");
    });

    it("keeps the worst alert under the size where Gmail cuts a mail (about 100 KB)", () => {
        const long = (n: number) => `Zeile ${String(n)}: ${"x".repeat(280)}`;
        const many = Array.from({ length: 30 }, (_value, index) => CHANGE(`https://example.de/seite-${String(index)}/${"a".repeat(150)}`, "privacy", Array.from({ length: 50 }, (_a, n) => long(n)), Array.from({ length: 50 }, (_a, n) => long(n))));
        const mail = findingsMail({ ...ALERT, changes: many, changesUrl: "https://lanthari.de/sites/s1/changes", findings: Array.from({ length: 25 }, (_value, index) => finding(`k${String(index)}`, "high", "T".repeat(200))) });

        expect(Buffer.byteLength(mail.html ?? "", "utf8")).toBeLessThan(100_000);
    });

    // Not a test: with `MAIL_PREVIEW_DIR` set, the mails are written as files to look at in a browser.
    it.runIf(process.env["MAIL_PREVIEW_DIR"] !== undefined)("writes the mails for a look", () => {
        const dir = String(process.env["MAIL_PREVIEW_DIR"]);

        mkdirSync(dir, { recursive: true });
        MAILS.forEach(([id, mail]) => writeFileSync(join(dir, `${id}.html`), mail.html ?? ""));
    });
});
