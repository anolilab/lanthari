import { describe, expect, it } from "vitest";

import { deleteAccountMail, invitationMail, ownershipMail, resetMail, verificationMail } from "../../lunora/lib/account-mail";
import { escapeHtml, renderMailHtml } from "../../lunora/lib/mail-layout";

const URL_WITH_QUERY = "https://lanthari.de/api/auth/verify-email?token=a.b.c&callbackURL=%2Fdashboard";
const LOCALES = ["de", "en"] as const;

const all = (locale: "de" | "en") => [
    ["verification", verificationMail(locale, URL_WITH_QUERY)],
    ["reset", resetMail(locale, URL_WITH_QUERY)],
    ["invitation", invitationMail(locale, { link: URL_WITH_QUERY, organization: "Agentur", role: "member", who: "Alex" })],
    ["delete", deleteAccountMail(locale, { deleted: [], exportUrl: "https://x.example/e", handedOver: [], url: URL_WITH_QUERY })],
    ["ownership", ownershipMail(locale, { organization: "Agentur", url: URL_WITH_QUERY })],
] as const;

describe("account mails", () => {
    it.each(LOCALES.flatMap((locale) => all(locale).map(([name, mail]) => [locale, name, mail] as const)))("%s %s: an HTML body next to the plain text, with the link in both", (_locale, _name, mail) => {
        expect(mail.text).toContain(URL_WITH_QUERY);
        // The link is HTML-escaped in the attribute (`&` becomes `&amp;`), once on the button and once written out below it.
        const escaped = escapeHtml(URL_WITH_QUERY);
        expect(mail.html.split(`href="${escaped}"`)).toHaveLength(3);
        expect(mail.html).toContain("<!doctype html>");
        expect(mail.html).not.toContain("<script");
    });

    it("sets the language of the document", () => {
        expect(verificationMail("de", "https://x.example/").html).toContain('<html lang="de">');
        expect(verificationMail("en", "https://x.example/").html).toContain('<html lang="en">');
    });

    it("escapes what a person chose: an organization name and a sender name", () => {
        const mail = invitationMail("en", { link: "https://x.example/i", organization: '<img src=x onerror="alert(1)">', role: "member", who: "<b>Eve</b> & co" });
        expect(mail.html).not.toContain("<img src=x");
        expect(mail.html).not.toContain("<b>Eve");
        expect(mail.html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
        expect(mail.html).toContain("&lt;b&gt;Eve&lt;/b&gt; &amp; co");
    });

    it("names what happens to the organisations in the mail that confirms deleting an account, and nothing of it when there is none", () => {
        const url = "https://x.example/d";
        const exportUrl = "https://x.example/e";
        const mail = deleteAccountMail("de", { deleted: ["Eins & Söhne", "Zwei"], exportUrl, handedOver: [{ organization: "<b>Drei</b>", successor: "Alex" }], url });

        expect(mail.text).toContain("Mit deinem Konto gelöscht, mit allen Websites und Berichten: Eins & Söhne, Zwei. Lade die Daten vorher herunter: https://x.example/e");
        expect(mail.text).toContain("<b>Drei</b> geht an Alex über.");
        expect(mail.html).toContain("Eins &amp; Söhne, Zwei");
        expect(mail.html).not.toContain("<b>Drei</b>");
        expect(deleteAccountMail("de", { deleted: [], exportUrl, handedOver: [], url }).text).not.toMatch(/Websites|geht an|Stand von jetzt/);
    });

    it("keeps the subjects and the plain text as they were", () => {
        expect(verificationMail("de", "https://x.example/v").subject).toBe("Bestätige deine E-Mail-Adresse für Lanthari");
        expect(verificationMail("de", "https://x.example/v").text).toBe(
            "Bestätige deine E-Mail-Adresse, um die Anmeldung abzuschließen:\nhttps://x.example/v\n\nWenn du dich nicht bei Lanthari angemeldet hast, ignoriere diese Mail.\n",
        );
    });
});

describe("renderMailHtml", () => {
    it("renders a mail without a button", () => {
        const html = renderMailHtml("en", { heading: "Hello", paragraphs: ["One."], preheader: "Pre", reason: "Because." });
        expect(html).toContain("Hello");
        expect(html).not.toContain("<a href=\"https://x");
        expect(html).not.toContain("Copy this link");
    });
});
