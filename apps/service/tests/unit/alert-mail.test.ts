import { describe, expect, it } from "vitest";

import { failedMail, findingsMail } from "../../lunora/lib/alert-mail";
import { sign, verify } from "../../lunora/lib/signing";

const base = { reportUrl: "https://app.example/sites/s1", siteName: "Beispiel", unsubscribeUrl: "https://app.example/unsubscribe?x" };
const finding = { group: "g", key: "k", ruleId: "r", severity: "high" as const, title: "Cookie vor Einwilligung" };

describe("alert mails", () => {
    it("names the observation, its severity, the report link and the unsubscribe link, in German", () => {
        const mail = findingsMail({ ...base, findings: [finding], locale: "de" });

        expect(mail.subject).toBe("Beispiel: 1 neue Beobachtung");
        expect(mail.text).toContain("Cookie vor Einwilligung (hoch)");
        expect(mail.text).toContain(base.reportUrl);
        expect(mail.text).toContain(base.unsubscribeUrl);
        expect(mail.text).toContain("keine Rechtsberatung");
    });

    it("writes English for an English site and caps a long list", () => {
        const many = Array.from({ length: 25 }, (_, index) => ({ ...finding, key: `k${index}` }));
        const mail = findingsMail({ ...base, findings: many, locale: "en" });

        expect(mail.subject).toBe("Beispiel: 25 new observations");
        expect(mail.text).toContain("… and 5 more");
        expect(mail.text).toContain("not legal advice");
    });

    it("says so when a finding is on a page that was read for the first time, so it does not read like a regression", () => {
        const first = { ...finding, key: "first", title: "Neue Seite" };
        const mail = findingsMail({ ...base, findings: [finding, first], firstRead: new Set(["first"]), locale: "de" });

        expect(mail.text).toContain("Cookie vor Einwilligung (hoch)\n");
        expect(mail.text).toContain("Neue Seite (hoch, Seite zum ersten Mal geprüft)");
        expect(mail.text).toContain("zum ersten Mal gelesen hat");
        expect(findingsMail({ ...base, findings: [first], firstRead: new Set(["first"]), locale: "en" }).text).toContain("(high, page checked for the first time)");
        // Nothing to explain when no finding comes from a first read.
        expect(findingsMail({ ...base, findings: [finding], firstRead: new Set(["other"]), locale: "de" }).text).not.toContain("zum ersten Mal");
    });

    it("the failure mail promises no more than one notice", () => {
        expect(failedMail({ ...base, locale: "de" }).text).toContain("nur, wenn sich daran etwas ändert");
    });
});

describe("signed links", () => {
    it("verifies what it signed and nothing else", async () => {
        const signature = await sign("secret", "unsubscribe", "org1", "site1", "a@example.de");

        expect(await verify("secret", signature, "unsubscribe", "org1", "site1", "a@example.de")).toBe(true);
        expect(await verify("secret", signature, "unsubscribe", "org2", "site1", "a@example.de")).toBe(false);
        expect(await verify("secret", signature, "unsubscribe", "org1", "site1", "b@example.de")).toBe(false);
        expect(await verify("other", signature, "unsubscribe", "org1", "site1", "a@example.de")).toBe(false);
        expect(await verify("secret", signature, "other-purpose", "org1", "site1", "a@example.de")).toBe(false);
        expect(await verify("secret", "", "unsubscribe", "org1", "site1", "a@example.de")).toBe(false);
    });
});
