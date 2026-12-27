/**
 * The two mails a site's recipients get: new observations after a run, and a notice that a run failed.
 * German or English by the site's language. Wording is observation, not advice: what was found, how serious
 * it is by the rule's own severity, and where the full report is.
 */
import { mailHtml } from "../../src/mail/doc.js";
import { halves } from "./mail-halves.js";
import type { Half } from "./mail-halves.js";
import type { MailLocale } from "./mail-locale.js";
import type { AlertChange } from "./change-text.js";
import { CHANGES_HEADING, describeChange, oneLine } from "./change-text.js";
import type { Severity, StoredFinding } from "./findings.js";
import type { Mail } from "./send-once.js";

export interface MailInput {
    locale: "de" | "en";
    reportUrl: string;
    siteName: string;
    unsubscribeUrl: string;
}

/** The severity's word in each language, for every mail that names one. */
export const SEVERITY = { de: { high: "hoch", low: "niedrig", medium: "mittel" }, en: { high: "high", low: "low", medium: "medium" } } as const;

const footer = (input: MailInput): string =>
    input.locale === "de"
        ? `\nDas sind Beobachtungen einer automatischen Prüfung, keine Rechtsberatung.\nDiese Meldungen abbestellen: ${input.unsubscribeUrl}\n`
        : `\nThese are observations from an automated check, not legal advice.\nUnsubscribe from these messages: ${input.unsubscribeUrl}\n`;

const FIRST_READ = { de: "Seite zum ersten Mal geprüft", en: "page checked for the first time" } as const;

const FIRST_READ_NOTE = {
    de: `Mit „${FIRST_READ.de}“ sind Beobachtungen markiert, die auf Seiten stehen, die diese Prüfung zum ersten Mal gelesen hat. Sie sind nicht erst jetzt auf der Website entstanden, sondern neu in der Prüfung.`,
    en: `Observations marked “${FIRST_READ.en}” are on pages this check read for the first time. They did not just appear on the website; they are new to the check.`,
} as const;

/** The most changed pages a mail lists; the rest is a count and the link to the app. */
const MAX_MAIL_CHANGES = 30;

/** The "Geänderte Seiten" block: one line per page with before and after, and for a text the lines that were added and removed. */
const changesBlock = (input: MailInput & { changes: readonly AlertChange[]; changesUrl?: string | undefined }): string => {
    const isDe = input.locale === "de";
    const entries = input.changes.slice(0, MAX_MAIL_CHANGES).map((change) => {
        const head = `- ${oneLine(change.url, 200)}: ${oneLine(describeChange(change, input.locale), 400)}`;
        const added = change.added.length === 0 || (change.kind === "tracking") ? [] : [isDe ? "  Neu:" : "  Added:", ...change.added.map((entry) => `  + ${oneLine(entry, 300)}`), ...(change.addedCount > change.added.length ? [`  … ${change.addedCount - change.added.length} ${isDe ? "weitere" : "more"}`] : [])];
        const removed =
            change.removed.length === 0 || change.kind === "tracking" ? [] : [isDe ? "  Entfernt:" : "  Removed:", ...change.removed.map((entry) => `  - ${oneLine(entry, 300)}`), ...(change.removedCount > change.removed.length ? [`  … ${change.removedCount - change.removed.length} ${isDe ? "weitere" : "more"}`] : [])];

        return [head, ...added, ...removed].join("\n");
    });
    const more = input.changes.length > MAX_MAIL_CHANGES ? `\n${isDe ? `… und ${input.changes.length - MAX_MAIL_CHANGES} weitere` : `… and ${input.changes.length - MAX_MAIL_CHANGES} more`}` : "";
    const link = input.changesUrl === undefined ? "" : `\n\n${isDe ? "Alle Änderungen mit Vorher und Nachher und dem vollständigen Textvergleich" : "All changes with before and after and the full text diff"}:\n${input.changesUrl}`;

    return `${CHANGES_HEADING[input.locale]}:\n\n${entries.join("\n")}${more}${link}`;
};

const countWords = (locale: "de" | "en", findings: number, changes: number): string => {
    const found = locale === "de" ? (findings === 1 ? "1 neue Beobachtung" : `${findings} neue Beobachtungen`) : findings === 1 ? "1 new observation" : `${findings} new observations`;
    const changed = locale === "de" ? (changes === 1 ? "1 geänderte Seite" : `${changes} geänderte Seiten`) : changes === 1 ? "1 changed page" : `${changes} changed pages`;

    return [...(findings > 0 || changes === 0 ? [found] : []), ...(changes > 0 ? [changed] : [])].join(", ");
};

/**
 * `firstRead` holds the anchors of the findings that are on a page this check read for the first time: they read as news, not as a
 * regression. `changes` are the pages that changed since the check before; a check with only those is mailed with its own subject.
 */
const findingsText = (input: MailInput & { changes?: readonly AlertChange[]; changesUrl?: string | undefined; findings: readonly StoredFinding[]; firstRead?: ReadonlySet<string> }): Mail => {
    const count = input.findings.length;
    const changes = input.changes ?? [];
    const isFirstRead = (finding: StoredFinding): boolean => input.firstRead?.has(finding.key) === true;
    const lines = input.findings.slice(0, 20).map((finding) => `- ${finding.title} (${SEVERITY[input.locale][finding.severity as Severity]}${isFirstRead(finding) ? `, ${FIRST_READ[input.locale]}` : ""})`);
    const more = count > 20 ? (input.locale === "de" ? `\n… und ${count - 20} weitere` : `\n… and ${count - 20} more`) : "";
    const note = input.findings.slice(0, 20).some((finding) => isFirstRead(finding)) ? `\n\n${FIRST_READ_NOTE[input.locale]}` : "";
    const block = changes.length === 0 ? "" : `\n\n${changesBlock({ ...input, changes })}`;
    const subject = `${input.siteName}: ${countWords(input.locale, count, changes.length)}`;

    if (count === 0 && changes.length > 0) {
        return input.locale === "de"
            ? { subject, text: `Die letzte Prüfung von ${input.siteName} hat Änderungen an Seiten gefunden:${block}\n\nDen Bericht der Prüfung gibt es hier:\n${input.reportUrl}\n${footer(input)}` }
            : { subject, text: `The latest check of ${input.siteName} found changes to pages:${block}\n\nThe report of the check:\n${input.reportUrl}\n${footer(input)}` };
    }

    if (input.locale === "de") {
        return {
            subject,
            text: `Die letzte Prüfung von ${input.siteName} hat neue Beobachtungen ergeben:\n\n${lines.join("\n")}${more}${note}${block}\n\nDen vollständigen Bericht mit Grundlage und Empfehlung gibt es hier:\n${input.reportUrl}\n${footer(input)}`,
        };
    }

    return {
        subject,
        text: `The latest check of ${input.siteName} found new observations:\n\n${lines.join("\n")}${more}${note}${block}\n\nThe full report with basis and recommendation:\n${input.reportUrl}\n${footer(input)}`,
    };
};

const failedText = (input: MailInput): Mail =>
    input.locale === "de"
        ? {
              subject: `${input.siteName}: Die Prüfung ist fehlgeschlagen`,
              text: `Die letzte Prüfung von ${input.siteName} konnte nicht abgeschlossen werden. Wir versuchen es beim nächsten Termin erneut und melden uns nur, wenn sich daran etwas ändert.\n\nDie Prüfungen der Website:\n${input.reportUrl}\n${footer(input)}`,
          }
        : {
              subject: `${input.siteName}: the check failed`,
              text: `The latest check of ${input.siteName} could not be completed. We will try again at the next scheduled time and write again only if that changes.\n\nThe site's checks:\n${input.reportUrl}\n${footer(input)}`,
          };

/** The channel kinds as the owners know them. */
const CHANNEL_NAMES = { discord: "Discord", googlechat: "Google Chat", slack: "Slack", teams: "Microsoft Teams", telegram: "Telegram", webhook: "Webhook" } as const;

const reasonFor = (input: MailInput): string =>
    input.locale === "de" ? `Du erhältst diese Meldung, weil Du für ${input.siteName} als Empfänger eingetragen bist.` : `You get this message because you are a recipient for ${input.siteName}.`;

const unsubscribeFor = (input: MailInput): { label: string; url: string } => ({ label: input.locale === "de" ? "Diese Meldungen abbestellen" : "Unsubscribe from these messages", url: input.unsubscribeUrl });

export const disclaimerFor = (locale: "de" | "en"): string => (locale === "de" ? "Das sind Beobachtungen einer automatischen Prüfung, keine Rechtsberatung." : "These are observations from an automated check, not legal advice.");

/**
 * What the HTML of a mail shows of the changes: Gmail cuts a mail above about 100 KB and would hide the button and the unsubscribe link, so the
 * HTML names fewer pages and fewer lines than the text; the link to the full comparison carries the rest.
 */
const HTML_CHANGES = 15;
const HTML_LINES = 3;

/** The pages that changed, as rows: the tracking vendors show by name and carry no lines of a text. */
const changeItems = (changes: readonly AlertChange[], locale: "de" | "en") =>
    changes.slice(0, HTML_CHANGES).map((change) => ({
        added: change.kind === "tracking" ? [] : change.added.slice(0, HTML_LINES).map((entry) => oneLine(entry, 200)),
        removed: change.kind === "tracking" ? [] : change.removed.slice(0, HTML_LINES).map((entry) => oneLine(entry, 200)),
        summary: oneLine(describeChange(change, locale), 400),
        url: oneLine(change.url, 200),
    }));

export const findingsMail = (input: MailInput & { changes?: readonly AlertChange[]; changesUrl?: string | undefined; findings: readonly StoredFinding[]; firstRead?: ReadonlySet<string> }): Mail => {
    const mail = findingsText(input);
    const { locale } = input;
    const isDe = locale === "de";
    const changes = input.changes ?? [];
    const count = input.findings.length;
    const shown = input.findings.slice(0, 20);
    const firstRead = (finding: StoredFinding): boolean => input.firstRead?.has(finding.key) === true;
    const changesOnly = count === 0 && changes.length > 0;
    const moreChanges = changes.length > HTML_CHANGES ? [{ kind: "note", text: isDe ? `… und ${changes.length - HTML_CHANGES} weitere` : `… and ${changes.length - HTML_CHANGES} more` } as const] : [];
    const changesBlocks =
        changes.length === 0
            ? []
            : [
                  ...(changesOnly ? [] : [{ kind: "label", text: CHANGES_HEADING[locale] } as const]),
                  { kind: "changes", items: changeItems(changes, locale) } as const,
                  ...moreChanges,
                  ...(input.changesUrl === undefined
                      ? []
                      : [{ kind: "link", label: isDe ? "Alle Änderungen mit Vorher und Nachher und dem vollständigen Textvergleich" : "All changes with before and after and the full text comparison", url: input.changesUrl } as const]),
              ];

    return {
        ...mail,
        html: mailHtml(locale, {
            blocks: [
                {
                    kind: "p",
                    text: changesOnly
                        ? isDe
                            ? `Die letzte Prüfung von ${input.siteName} hat Änderungen an Seiten gefunden:`
                            : `The latest check of ${input.siteName} found changes to pages:`
                        : isDe
                          ? `Die letzte Prüfung von ${input.siteName} hat neue Beobachtungen ergeben:`
                          : `The latest check of ${input.siteName} found new observations:`,
                },
                ...(changesOnly ? [] : [{ kind: "findings", items: shown.map((finding) => ({ severity: finding.severity as Severity, title: firstRead(finding) ? `${finding.title} (${FIRST_READ[locale]})` : finding.title })) } as const]),
                ...(count > 20 ? [{ kind: "note", text: isDe ? `… und ${count - 20} weitere` : `… and ${count - 20} more` } as const] : []),
                ...(shown.some((finding) => firstRead(finding)) ? [{ kind: "note", text: FIRST_READ_NOTE[locale] } as const] : []),
                ...changesBlocks,
                { kind: "action", label: isDe ? "Bericht öffnen" : "Open the report", url: input.reportUrl },
                { kind: "note", text: disclaimerFor(locale) },
            ],
            heading: changesOnly ? `${CHANGES_HEADING[locale]}: ${input.siteName}` : isDe ? `Neue Beobachtungen: ${input.siteName}` : `New observations: ${input.siteName}`,
            preheader: mail.subject.slice(input.siteName.length + 2),
            reason: reasonFor(input),
            unsubscribe: unsubscribeFor(input),
        }),
    };
};

export const failedMail = (input: MailInput): Mail => {
    const mail = failedText(input);
    const isDe = input.locale === "de";

    return {
        ...mail,
        html: mailHtml(input.locale, {
            blocks: [
                {
                    kind: "p",
                    text: isDe
                        ? `Die letzte Prüfung von ${input.siteName} konnte nicht abgeschlossen werden. Wir versuchen es beim nächsten Termin erneut und melden uns nur, wenn sich daran etwas ändert.`
                        : `The latest check of ${input.siteName} could not be completed. We will try again at the next scheduled time and write again only if that changes.`,
                },
                { kind: "action", label: isDe ? "Prüfungen ansehen" : "See the checks", url: input.reportUrl },
            ],
            heading: isDe ? `Die Prüfung von ${input.siteName} ist fehlgeschlagen` : `The check of ${input.siteName} failed`,
            preheader: isDe ? "Wir versuchen es beim nächsten Termin erneut." : "We will try again at the next scheduled time.",
            reason: reasonFor(input),
            unsubscribe: unsubscribeFor(input),
        }),
    };
};

export const channelOffMail = (input: { host: string; kind: keyof typeof CHANNEL_NAMES; locale?: MailLocale | undefined; organizationName: string; settingsUrl: string }): Mail => {
    const name = CHANNEL_NAMES[input.kind];
    const de: Half = {
        action: { label: "Kanal prüfen", linkLabel: "Adresse prüfen und den Kanal wieder einschalten", url: input.settingsUrl },
        body: [
            { kind: "p", text: `Der Kanal ${name} (${input.host}) der Organisation ${input.organizationName} hat zehn Meldungen in Folge nicht angenommen und wurde abgeschaltet. Die Meldungen per E-Mail laufen weiter.` },
        ],
        lead: "Adresse prüfen und den Kanal wieder einschalten:",
        heading: `Kanal ${name} abgeschaltet`,
        preheader: `${name} hat zehn Meldungen in Folge nicht angenommen.`,
        reason: "Sie erhalten diese Nachricht als Inhaber oder Admin der Organisation, einmal pro Abschaltung.",
        subject: `${input.organizationName}: Benachrichtigungskanal ${name} abgeschaltet`,
        text: `Der Kanal ${name} (${input.host}) der Organisation ${input.organizationName} hat zehn Meldungen in Folge nicht angenommen und wurde abgeschaltet. Die Meldungen per E-Mail laufen weiter.\n\nAdresse prüfen und den Kanal wieder einschalten:\n${input.settingsUrl}\n\nSie erhalten diese Nachricht als Inhaber oder Admin der Organisation, einmal pro Abschaltung.\n`,
    };
    const en: Half = {
        action: { label: "Check the channel", linkLabel: "Check the address and turn the channel back on", url: input.settingsUrl },
        body: [
            { kind: "p", text: `The ${name} channel (${input.host}) of ${input.organizationName} did not accept ten alerts in a row and was turned off. Alerts by email go on.` },
        ],
        lead: "Check the address and turn the channel back on:",
        heading: `${name} channel turned off`,
        preheader: `${name} did not accept ten alerts in a row.`,
        reason: "You get this message as an owner or admin of the organisation, once each time a channel is turned off.",
        subject: `${input.organizationName}: alert channel ${name} turned off`,
        text: `The ${name} channel (${input.host}) of ${input.organizationName} did not accept ten alerts in a row and was turned off. Alerts by email go on.\n\nCheck the address and turn the channel back on:\n${input.settingsUrl}\n\nYou get this message as an owner or admin of the organisation, once each time a channel is turned off.\n`,
    };

    return halves(input.locale, de, en, {
        preheader: `${name} hat zehn Meldungen in Folge nicht angenommen. / ${name} did not accept ten alerts in a row.`,
        subject: `${input.organizationName}: Benachrichtigungskanal ${name} abgeschaltet / alert channel ${name} turned off`,
    });
};

export const loginPausedMail = (input: { host: string; locale?: MailLocale | undefined; organizationName: string; settingsUrl: string }): Mail => {
    const de: Half = {
        action: { label: "Zugangsdaten ändern", linkLabel: "Zugangsdaten prüfen und ändern", url: input.settingsUrl },
        body: [
            {
                kind: "p",
                text: `Die Anmeldung mit dem Testkonto für ${input.host} ist zweimal hintereinander fehlgeschlagen. Wir melden uns dort nicht mehr an, bis die Zugangsdaten geändert sind, damit das Konto nicht gesperrt wird. Der Bereich hinter dem Login steht in den Berichten unter „nicht geprüft“, frühere Beobachtungen dazu bleiben stehen.`,
            },
        ],
        lead: "Zugangsdaten prüfen und ändern:",
        heading: `Anmeldung für ${input.host} pausiert`,
        preheader: "Die Anmeldung ist zweimal fehlgeschlagen.",
        reason: `Sie erhalten diese Nachricht als Inhaber oder Admin der Organisation ${input.organizationName}, einmal pro Pause.`,
        subject: `${input.organizationName}: Anmeldung für ${input.host} pausiert`,
        text: `Die Anmeldung mit dem Testkonto für ${input.host} ist zweimal hintereinander fehlgeschlagen. Wir melden uns dort nicht mehr an, bis die Zugangsdaten geändert sind, damit das Konto nicht gesperrt wird. Der Bereich hinter dem Login steht in den Berichten unter „nicht geprüft“, frühere Beobachtungen dazu bleiben stehen.\n\nZugangsdaten prüfen und ändern:\n${input.settingsUrl}\n\nSie erhalten diese Nachricht als Inhaber oder Admin der Organisation ${input.organizationName}, einmal pro Pause.\n`,
    };
    const en: Half = {
        action: { label: "Change the login details", linkLabel: "Check and change the login details", url: input.settingsUrl },
        body: [
            {
                kind: "p",
                text: `The login with the test account for ${input.host} failed twice in a row. We no longer log in there until the login details are changed, so the account is not locked. In reports the area behind the login shows as "not checked", and earlier observations about it stay.`,
            },
        ],
        lead: "Check and change the login details:",
        heading: `Login for ${input.host} paused`,
        preheader: "The login failed twice in a row.",
        reason: `You get this message as an owner or admin of ${input.organizationName}, once for each pause.`,
        subject: `${input.organizationName}: login for ${input.host} paused`,
        text: `The login with the test account for ${input.host} failed twice in a row. We no longer log in there until the login details are changed, so the account is not locked. In reports the area behind the login shows as "not checked", and earlier observations about it stay.\n\nCheck and change the login details:\n${input.settingsUrl}\n\nYou get this message as an owner or admin of ${input.organizationName}, once for each pause.\n`,
    };

    return halves(input.locale, de, en, {
        preheader: "Die Anmeldung ist zweimal fehlgeschlagen. / The login failed twice in a row.",
        subject: `${input.organizationName}: Anmeldung für ${input.host} pausiert / login for ${input.host} paused`,
    });
};
