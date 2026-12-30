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

/** What the confirmation says about the organisations the person owns alone, by name. */
export interface AccountDeletion {
    /** Organisations that are deleted with the account. */
    deleted: readonly string[];
    exportUrl: string;
    /** Organisations that pass to another member. */
    handedOver: readonly { organization: string; successor: string }[];
    url: string;
}

export const deleteAccountMail = (locale: MailLocale, { deleted, exportUrl, handedOver, url }: AccountDeletion): AccountMail => {
    const en = locale === "en";
    const organizations = [
        ...(deleted.length === 0
            ? []
            : [
                  en
                      ? `Deleted with your account, with all websites and reports: ${deleted.join(", ")}. Download the data first: ${exportUrl}`
                      : `Mit deinem Konto gelöscht, mit allen Websites und Berichten: ${deleted.join(", ")}. Lade die Daten vorher herunter: ${exportUrl}`,
              ]),
        ...handedOver.map(({ organization, successor }) => (en ? `${organization} passes to ${successor}. A paid plan ends at the end of the paid period.` : `${organization} geht an ${successor} über. Ein bezahlter Plan endet zum Ende der bezahlten Zeit.`)),
        ...(deleted.length + handedOver.length === 0
            ? []
            : [
                  en
                      ? "This is how it stands now. If the team changes before you open the link, the team at that moment counts."
                      : "Das ist der Stand von jetzt. Ändert sich das Team, bevor du den Link öffnest, zählt das Team in dem Moment.",
              ]),
    ];
    const details = organizations.map((line) => `\n${line}\n`).join("");

    return en
        ? mail(
              locale,
              "Confirm deleting your Lanthari account",
              `Someone asked to delete your Lanthari account. This link deletes it, with your memberships and sessions:\n${url}\n${details}\nThis cannot be undone. If you did not ask for it, ignore this mail and change your password.\n`,
              {
                  button: { label: "Delete my account", url },
                  heading: "Confirm deleting your account",
                  notes: ["This cannot be undone. If you did not ask for it, ignore this mail and change your password."],
                  paragraphs: ["Someone asked to delete your Lanthari account. The link below deletes it, with your memberships and sessions.", ...organizations],
                  preheader: "Deleting your Lanthari account cannot be undone.",
                  reason: "You get this mail because deleting the account of this address was requested.",
              },
          )
        : mail(
              locale,
              "Bestätige das Löschen deines Lanthari-Kontos",
              `Jemand hat das Löschen deines Lanthari-Kontos angefordert. Dieser Link löscht es, mit deinen Mitgliedschaften und Sitzungen:\n${url}\n${details}\nDas lässt sich nicht rückgängig machen. Wenn du es nicht angefordert hast, ignoriere diese Mail und ändere dein Passwort.\n`,
              {
                  button: { label: "Konto löschen", url },
                  heading: "Löschen deines Kontos bestätigen",
                  notes: ["Das lässt sich nicht rückgängig machen. Wenn du es nicht angefordert hast, ignoriere diese Mail und ändere dein Passwort."],
                  paragraphs: ["Jemand hat das Löschen deines Lanthari-Kontos angefordert. Der Link unten löscht es, mit deinen Mitgliedschaften und Sitzungen.", ...organizations],
                  preheader: "Das Löschen deines Lanthari-Kontos lässt sich nicht rückgängig machen.",
                  reason: "Du erhältst diese Mail, weil das Löschen des Kontos dieser Adresse angefordert wurde.",
              },
          );
};

/** To the member an organisation passed to, because its only owner deleted their account. */
export const ownershipMail = (locale: MailLocale, { organization, url }: { organization: string; url: string }): AccountMail =>
    locale === "en"
        ? mail(
              locale,
              `You now own ${organization} on Lanthari`,
              `The previous owner of ${organization} deleted their account. The organization is now yours: you manage the team, the websites and the billing.\n\nA paid plan runs until the end of the paid period, because it was paid by the previous owner. To keep it, book it again under "Billing" after that.\n\nOpen Lanthari:\n${url}\n`,
              {
                  button: { label: "Open Lanthari", url },
                  heading: `You now own ${organization}`,
                  notes: ['A paid plan runs until the end of the paid period, because it was paid by the previous owner. To keep it, book it again under "Billing" after that.'],
                  paragraphs: [`The previous owner of ${organization} deleted their account. The organization is now yours: you manage the team, the websites and the billing.`],
                  preheader: `The previous owner of ${organization} deleted their account.`,
                  reason: "You get this mail because you are a member of this organization on Lanthari.",
              },
          )
        : mail(
              locale,
              `${organization} bei Lanthari gehört jetzt dir`,
              `Das Konto, dem ${organization} bisher gehörte, wurde gelöscht. Die Organisation gehört jetzt dir: Du verwaltest das Team, die Websites und die Abrechnung.\n\nEin bezahlter Plan läuft bis zum Ende der bezahlten Zeit, weil er über das gelöschte Konto bezahlt wurde. Willst du ihn behalten, buche ihn danach unter „Abrechnung“ neu.\n\nLanthari öffnen:\n${url}\n`,
              {
                  button: { label: "Lanthari öffnen", url },
                  heading: `${organization} gehört jetzt dir`,
                  notes: ["Ein bezahlter Plan läuft bis zum Ende der bezahlten Zeit, weil er über das gelöschte Konto bezahlt wurde. Willst du ihn behalten, buche ihn danach unter „Abrechnung“ neu."],
                  paragraphs: [`Das Konto, dem ${organization} bisher gehörte, wurde gelöscht. Die Organisation gehört jetzt dir: Du verwaltest das Team, die Websites und die Abrechnung.`],
                  preheader: `Das Konto, dem ${organization} bisher gehörte, wurde gelöscht.`,
                  reason: "Du erhältst diese Mail, weil du Mitglied dieser Organisation bei Lanthari bist.",
              },
          );
