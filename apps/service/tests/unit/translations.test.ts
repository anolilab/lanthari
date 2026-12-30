import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { invitationMail, resetMail, verificationMail } from "../../lunora/lib/account-mail";
import { failedMail, findingsMail } from "../../lunora/lib/alert-mail";
import { clientReportMail } from "../../lunora/lib/client-report-mail";
import { pastDueMail } from "../../lunora/lib/past-due-notice";

/** Every message the app and its mails show has an English version. */

const catalog = readFileSync(new URL("../../src/locales/en/messages.po", import.meta.url), "utf8");

describe("translations", () => {
    it("the English catalog has a translation for every message", () => {
        const untranslated = catalog
            .split("\n\n")
            .filter((entry) => /^msgid "(?!")/m.test(entry) && /^msgstr ""$/m.test(entry) && !/^msgstr ""\n"/m.test(entry))
            .map((entry) => /^msgid "(.*)"$/m.exec(entry)?.[1]);

        expect(untranslated).toStrictEqual([]);
    });

    it("every mail has a German and an English text", () => {
        const report = (locale: "de" | "en") => ({ agencyName: null, change: undefined, counts: { high: 1, low: 2, medium: 3 }, locale, month: "2026-11", open: [], reportUrl: undefined, siteName: "Shop", unsubscribeUrl: "https://app/u" }) as const;
        const site = { reportUrl: "https://app/r", siteName: "Shop", unsubscribeUrl: "https://app/u" };
        const pairs = [
            [verificationMail("de", "https://app/v"), verificationMail("en", "https://app/v")],
            [resetMail("de", "https://app/p"), resetMail("en", "https://app/p")],
            [invitationMail("de", { link: "https://app/i", organization: "Org", role: "member", who: "Ann" }), invitationMail("en", { link: "https://app/i", organization: "Org", role: "member", who: "Ann" })],
            [failedMail({ ...site, locale: "de" }), failedMail({ ...site, locale: "en" })],
            [findingsMail({ ...site, findings: [], locale: "de" }), findingsMail({ ...site, findings: [], locale: "en" })],
            [clientReportMail(report("de")), clientReportMail(report("en"))],
        ];

        for (const [german, english] of pairs) {
            expect(english?.subject).not.toBe(german?.subject);
            expect(english?.text).not.toBe(german?.text);
        }

        // The failed-payment mail goes to people whose language is not known: both languages in one.
        const both = pastDueMail({ billingUrl: "https://app/b", graceEndsAt: Date.UTC(2026, 11, 24), organizationName: "Org", planName: "Pro" });

        expect(both.text).toContain("fehlgeschlagen");
        expect(both.text).toContain("failed");
    });
});
