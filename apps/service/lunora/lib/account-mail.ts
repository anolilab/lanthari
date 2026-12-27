/**
 * The mails better-auth sends for an account and an invitation, in German or English (`mail-locale.ts`). The service name
 * is the brand and stays as it is in both. Each mail has an HTML body (`mail-layout.ts`) and a plain-text twin with the same content.
 */
import { type MailContent, renderMailHtml } from "./mail-layout.js";
import type { MailLocale } from "./mail-locale.js";

export interface AccountMail {
    html: string;
    subject: string;
    text: string;
}

const mail = (locale: MailLocale, subject: string, text: string, content: MailContent): AccountMail => ({ html: renderMailHtml(locale, content), subject, text });

export const verificationMail = (locale: MailLocale, url: string): AccountMail =>
    locale === "en"
        ? mail(locale, "Confirm your email address for Lanthari", `Confirm your email address to finish signing up:\n${url}\n\nIf you did not sign up for Lanthari, ignore this mail.\n`, {
              button: { label: "Confirm email address", url },
              heading: "Confirm your email address",
              notes: ["If you did not sign up for Lanthari, ignore this mail. Nothing happens until the link is opened."],
              paragraphs: ["Welcome to Lanthari. Confirm your email address to finish signing up."],
              preheader: "One click finishes your sign-up.",
              reason: "You get this mail because this address was used to sign up for Lanthari.",
          })
        : mail(locale, "Bestätige deine E-Mail-Adresse für Lanthari", `Bestätige deine E-Mail-Adresse, um die Anmeldung abzuschließen:\n${url}\n\nWenn du dich nicht bei Lanthari angemeldet hast, ignoriere diese Mail.\n`, {
              button: { label: "E-Mail-Adresse bestätigen", url },
              heading: "Bestätige deine E-Mail-Adresse",
              notes: ["Wenn du dich nicht bei Lanthari angemeldet hast, ignoriere diese Mail. Solange du den Link nicht öffnest, passiert nichts."],
              paragraphs: ["Willkommen bei Lanthari. Bestätige deine E-Mail-Adresse, um die Anmeldung abzuschließen."],
              preheader: "Ein Klick schließt deine Anmeldung ab.",
              reason: "Du erhältst diese Mail, weil diese Adresse für eine Anmeldung bei Lanthari verwendet wurde.",
          });

export const resetMail = (locale: MailLocale, url: string): AccountMail =>
    locale === "en"
        ? mail(locale, "Set a new password for Lanthari", `Set a new password here:\n${url}\n\nThe link works once. If you did not ask for it, ignore this mail; your password stays as it is.\n`, {
              button: { label: "Set a new password", url },
              heading: "Set a new password",
              notes: ["The link works once. If you did not ask for it, ignore this mail; your password stays as it is."],
              paragraphs: ["Someone asked to set a new password for your Lanthari account. Use the button to choose one."],
              preheader: "Choose a new password for your Lanthari account.",
              reason: "You get this mail because a password reset was requested for this address.",
          })
        : mail(locale, "Neues Passwort für Lanthari", `Hier legst du ein neues Passwort fest:\n${url}\n\nDer Link gilt einmal. Wenn du ihn nicht angefordert hast, ignoriere diese Mail; dein Passwort bleibt, wie es ist.\n`, {
              button: { label: "Neues Passwort festlegen", url },
              heading: "Neues Passwort festlegen",
              notes: ["Der Link gilt einmal. Wenn du ihn nicht angefordert hast, ignoriere diese Mail; dein Passwort bleibt, wie es ist."],
              paragraphs: ["Für dein Lanthari-Konto wurde ein neues Passwort angefordert. Mit dem Button legst du eines fest."],
              preheader: "Lege ein neues Passwort für dein Lanthari-Konto fest.",
              reason: "Du erhältst diese Mail, weil für diese Adresse ein neues Passwort angefordert wurde.",
          });

const ROLE_NAME: Record<MailLocale, Record<string, string>> = {
    de: { admin: "Admin", client: "Kunde", member: "Mitglied", owner: "Inhaber", viewer: "Betrachter" },
    en: { admin: "admin", client: "client", member: "member", owner: "owner", viewer: "viewer" },
};

export const invitationMail = (locale: MailLocale, input: { link: string; organization: string; role: string; who: string }): AccountMail => {
    const role = ROLE_NAME[locale][input.role] ?? input.role;

    return locale === "en"
        ? mail(
              locale,
              `Invitation to ${input.organization} on Lanthari`,
              `${input.who} invited you to ${input.organization} on Lanthari, as ${role}.\n\nSee and accept the invitation:\n${input.link}\n\nThe invitation is valid for two days. Sign in or create an account with this address.`,
              {
                  button: { label: "View invitation", url: input.link },
                  heading: `Join ${input.organization}`,
                  notes: ["The invitation is valid for two days. Sign in or create an account with this address."],
                  paragraphs: [`${input.who} invited you to ${input.organization} on Lanthari, as ${role}.`],
                  preheader: `${input.who} invited you to ${input.organization}.`,
                  reason: "You get this mail because someone invited this address to an organization on Lanthari.",
              },
          )
        : mail(
              locale,
              `Einladung zu ${input.organization} bei Lanthari`,
              `${input.who} hat dich zu ${input.organization} bei Lanthari eingeladen, als ${role}.\n\nEinladung ansehen und annehmen:\n${input.link}\n\nDie Einladung gilt zwei Tage. Mit dieser Adresse musst du dich anmelden oder ein Konto anlegen.`,
              {
                  button: { label: "Einladung ansehen", url: input.link },
                  heading: `Einladung zu ${input.organization}`,
                  notes: ["Die Einladung gilt zwei Tage. Mit dieser Adresse musst du dich anmelden oder ein Konto anlegen."],
                  paragraphs: [`${input.who} hat dich zu ${input.organization} bei Lanthari eingeladen, als ${role}.`],
                  preheader: `${input.who} hat dich zu ${input.organization} eingeladen.`,
                  reason: "Du erhältst diese Mail, weil jemand diese Adresse zu einer Organisation bei Lanthari eingeladen hat.",
              },
          );
};

export const deleteAccountMail = (locale: MailLocale, url: string): AccountMail =>
    locale === "en"
        ? mail(
              locale,
              "Confirm deleting your Lanthari account",
              `Someone asked to delete your Lanthari account. This link deletes it, with your memberships and sessions:\n${url}\n\nThis cannot be undone. If you did not ask for it, ignore this mail and change your password.\n`,
              {
                  button: { label: "Delete my account", url },
                  heading: "Confirm deleting your account",
                  notes: ["This cannot be undone. If you did not ask for it, ignore this mail and change your password."],
                  paragraphs: ["Someone asked to delete your Lanthari account. The link below deletes it, with your memberships and sessions."],
                  preheader: "Deleting your Lanthari account cannot be undone.",
                  reason: "You get this mail because deleting the account of this address was requested.",
              },
          )
        : mail(
              locale,
              "Bestätige das Löschen deines Lanthari-Kontos",
              `Jemand hat das Löschen deines Lanthari-Kontos angefordert. Dieser Link löscht es, mit deinen Mitgliedschaften und Sitzungen:\n${url}\n\nDas lässt sich nicht rückgängig machen. Wenn du es nicht angefordert hast, ignoriere diese Mail und ändere dein Passwort.\n`,
              {
                  button: { label: "Konto löschen", url },
                  heading: "Löschen deines Kontos bestätigen",
                  notes: ["Das lässt sich nicht rückgängig machen. Wenn du es nicht angefordert hast, ignoriere diese Mail und ändere dein Passwort."],
                  paragraphs: ["Jemand hat das Löschen deines Lanthari-Kontos angefordert. Der Link unten löscht es, mit deinen Mitgliedschaften und Sitzungen."],
                  preheader: "Das Löschen deines Lanthari-Kontos lässt sich nicht rückgängig machen.",
                  reason: "Du erhältst diese Mail, weil das Löschen des Kontos dieser Adresse angefordert wurde.",
              },
          );
