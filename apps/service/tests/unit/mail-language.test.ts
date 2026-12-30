import { describe, expect, it } from "vitest";

import { channelOffMail, loginPausedMail } from "../../lunora/lib/alert-mail";
import { downgradeMail, notifyDowngrade } from "../../lunora/lib/downgrade-notice";
import { personLocale, storedLocale } from "../../lunora/lib/mail-locale";
import { notifyPastDue, pastDueMail } from "../../lunora/lib/past-due-notice";
import type { Mail } from "../../lunora/lib/send-once";
import { notifyTrial } from "../../lunora/lib/trial-notice";

/**
 * The language of the mails that are not an answer to a request: each owner and admin gets the language stored on their account. A person who stored
 * none gets what they got before the language was kept: both languages for a notice that had both, German for the plan change, the organisation's language for a trial.
 */

describe("the language stored on an account", () => {
    it("is a language the service writes in, or nothing", () => {
        expect(storedLocale("de")).toBe("de");
        expect(storedLocale("en")).toBe("en");

        for (const value of ["fr", "", null, undefined, 3, "EN"]) {
            expect(storedLocale(value), String(value)).toBeUndefined();
        }
    });

    it("wins over the request's language, which only answers where nothing is stored", () => {
        const english = new Request("https://x.test", { headers: { "accept-language": "en" } });

        expect(personLocale("de", english)).toBe("de");
        expect(personLocale(undefined, english)).toBe("en");
        expect(personLocale("fr", undefined)).toBe("de");
    });
});

describe("a notice in the language the person stored", () => {
    const channel = { host: "hooks.slack.com", kind: "slack", organizationName: "Muster GmbH", settingsUrl: "https://lanthari.de/settings/notifications" } as const;
    const login = { host: "example.de", organizationName: "Muster GmbH", settingsUrl: "https://lanthari.de/sites/s1?tab=settings" } as const;
    const past = { billingUrl: "https://lanthari.de/settings/billing", graceEndsAt: Date.UTC(2027, 0, 3), organizationName: "Muster GmbH", planName: "Pro" } as const;

    it.each([
        ["channel off", (locale?: "de" | "en") => channelOffMail({ ...channel, locale })],
        ["login paused", (locale?: "de" | "en") => loginPausedMail({ ...login, locale })],
        ["payment failed", (locale?: "de" | "en") => pastDueMail({ ...past, locale })],
    ] as const)("%s: German alone, English alone, or both when none is stored", (_name, build) => {
        const [de, en, both] = [build("de"), build("en"), build(undefined)];

        expect(de.html).toContain('<html lang="de">');
        expect(de.html).not.toContain('lang="en"');
        expect(en.html).toContain('<html lang="en">');
        expect(en.html).not.toContain('lang="de"');
        expect(de.text).not.toContain("---");
        expect(en.text).not.toContain("---");
        expect(both.text).toBe([de.text, en.text].join("\n---\n\n"));
        expect(both.html).toContain('<div lang="en">');
        expect(de.subject).not.toContain(" / ");
        expect(en.subject).not.toContain(" / ");
        expect(both.subject).toContain(" / ");
    });

    it("the plan change in English: the facts, the date and the export", () => {
        const input = { changedAt: Date.UTC(2026, 11, 1), exportUrl: "https://lanthari.de/settings/data", from: "agency", loginsErased: 1, organizationName: "Muster GmbH", paused: 3, to: "free" };
        const en = downgradeMail({ ...input, locale: "en" });

        expect(en.subject).toBe("Muster GmbH: plan changed to Free");
        expect(en.text).toContain("The plan of Muster GmbH changed from Agency to Free on 1 December 2026.");
        expect(en.text).toContain("Reports older than 30 days are deleted from 31 December 2026; download them before then.");
        expect(en.text).toContain("https://lanthari.de/settings/data");
        expect(en.html).toContain('<html lang="en">');
        expect(downgradeMail(input).subject).toBe("Muster GmbH: Plan auf Free gewechselt");
        expect(downgradeMail({ ...input, locale: "de" }).text).toBe(downgradeMail(input).text);
    });
});

describe("one mail per recipient, each in their language", () => {
    const sentMails = (): { mails: (Mail & { to: string })[]; deps: { claim: () => Promise<boolean>; release: () => Promise<void>; send: (mail: Mail & { to: string }) => Promise<void> } } => {
        const mails: (Mail & { to: string })[] = [];

        return {
            deps: {
                claim: async () => true,
                release: async () => undefined,
                send: async (mail) => {
                    mails.push(mail);
                },
            },
            mails,
        };
    };
    const recipients = async () => ({ emails: ["de@x.test", "en@x.test", "none@x.test"], locales: { "de@x.test": "de", "en@x.test": "en" } as const, name: "Muster GmbH" });

    it("the plan change: German, English, and German where nothing is stored", async () => {
        const { deps, mails } = sentMails();

        await notifyDowngrade({ ...deps, appUrl: "https://lanthari.de", recipients }, "org_1", { changedAt: Date.UTC(2026, 11, 1), from: "agency", loginsErased: 0, paused: 0, to: "free" });

        expect(mails.map((mail) => mail.subject)).toEqual(["Muster GmbH: Plan auf Free gewechselt", "Muster GmbH: plan changed to Free", "Muster GmbH: Plan auf Free gewechselt"]);
    });

    it("the trial reminder: the stored language, else the language of the trial", async () => {
        const { deps, mails } = sentMails();

        await notifyTrial({ ...deps, appUrl: "https://lanthari.de", recipients }, { endsAt: Date.UTC(2026, 11, 15, 8), kind: "last-day", locale: "en", organizationId: "org_1", paidPlansOnSale: true });

        expect(mails.map((mail) => mail.to + ": " + (mail.text.startsWith("The Pro trial") ? "en" : "de"))).toEqual(["de@x.test: de", "en@x.test: en", "none@x.test: en"]);
    });

    it("the failed payment: one language for those who chose, both for the rest", async () => {
        const { deps, mails } = sentMails();

        await notifyPastDue(
            {
                ...deps,
                appUrl: "https://lanthari.de",
                listSubscriptions: async () => [{ currentPeriodEnd: Date.UTC(2026, 11, 20), id: "sub_1", priceId: "price_1", state: "past_due" }],
                planName: () => "Pro",
                recipients,
            },
            "org_1",
        );

        expect(mails.map((mail) => mail.subject.includes(" / "))).toEqual([false, false, true]);
    });
});
