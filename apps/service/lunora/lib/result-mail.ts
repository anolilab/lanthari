/**
 * The mail a site on a plan without alerts gets after each scheduled check: how many observations the check found, what is new and what
 * is gone since the check before, and a link to the report. Numbers only, and nothing about other plans: it reports on a check the
 * person ordered, so it must stay free of advertising.
 */
import { mailHtml } from "../../src/mail/doc.js";
import { disclaimerFor } from "./alert-mail.js";
import type { MailLocale } from "./mail-locale.js";
import type { Mail } from "./send-once.js";

interface ResultMailInput {
    locale: MailLocale;
    reportUrl: string;
    siteName: string;
    unsubscribeUrl: string;
}

export interface CheckResult {
    /** Against the check before: `"rules"` when the rules changed since, which makes a comparison meaningless. */
    change: { fixed: number; fresh: number; freshOnFirstRead: number } | "rules";
    counts: { high: number; low: number; medium: number };
}

const COPY = {
    de: {
        action: "Bericht öffnen",
        changed: (fixed: number, fresh: number): string => `Seit der Prüfung davor: ${String(fresh)} neu, ${String(fixed)} nicht mehr zu sehen.`,
        counts: (high: number, medium: number, low: number): string => `Beobachtungen im Bericht: ${String(high)} mit hohem, ${String(medium)} mit mittlerem und ${String(low)} mit niedrigem Schweregrad.`,
        failed: (site: string): string => `Die letzte regelmäßige Prüfung von ${site} konnte nicht abgeschlossen werden. Wir versuchen es beim nächsten Termin erneut.`,
        failedAction: "Prüfungen ansehen",
        failedHeading: (site: string): string => `Die Prüfung von ${site} ist fehlgeschlagen`,
        failedSubject: (site: string): string => `${site}: Die Prüfung ist fehlgeschlagen`,
        firstRead: (count: number): string =>
            count === 1 ? "1 der neuen Beobachtungen steht auf einer Seite, die zum ersten Mal geprüft wurde." : `${String(count)} der neuen Beobachtungen stehen auf Seiten, die zum ersten Mal geprüft wurden.`,
        heading: (site: string): string => `${site} wurde geprüft`,
        intro: (site: string): string => `Die regelmäßige Prüfung von ${site} ist fertig.`,
        reason: (site: string): string => `Du erhältst diese Mail als Inhaber oder Admin nach jeder regelmäßigen Prüfung von ${site}.`,
        rules: "Das Regelwerk hat sich seit der Prüfung davor geändert. Ein Vergleich sagt deshalb diesmal wenig.",
        subject: (site: string, fixed: number, fresh: number): string => `${site}: ${String(fresh)} neu, ${String(fixed)} nicht mehr zu sehen`,
        subjectRules: (site: string): string => `${site}: Die Prüfung ist fertig`,
        unsubscribe: "Diese Mail abbestellen",
    },
    en: {
        action: "Open the report",
        changed: (fixed: number, fresh: number): string => `Since the check before: ${String(fresh)} new, ${String(fixed)} no longer seen.`,
        counts: (high: number, medium: number, low: number): string => `Observations in the report: ${String(high)} of high, ${String(medium)} of medium and ${String(low)} of low severity.`,
        failed: (site: string): string => `The latest regular check of ${site} could not be completed. We will try again at the next scheduled time.`,
        failedAction: "See the checks",
        failedHeading: (site: string): string => `The check of ${site} failed`,
        failedSubject: (site: string): string => `${site}: the check failed`,
        firstRead: (count: number): string =>
            count === 1 ? "1 of the new observations is on a page that was checked for the first time." : `${String(count)} of the new observations are on pages that were checked for the first time.`,
        heading: (site: string): string => `${site} was checked`,
        intro: (site: string): string => `The regular check of ${site} is done.`,
        reason: (site: string): string => `You get this mail as an owner or admin after each regular check of ${site}.`,
        rules: "The rules changed since the check before, so a comparison says little this time.",
        subject: (site: string, fixed: number, fresh: number): string => `${site}: ${String(fresh)} new, ${String(fixed)} no longer seen`,
        subjectRules: (site: string): string => `${site}: the check is done`,
        unsubscribe: "Unsubscribe from this mail",
    },
} as const;

export const resultMail = (input: CheckResult & ResultMailInput): Mail => {
    const copy = COPY[input.locale];
    const { change, counts, reportUrl, siteName, unsubscribeUrl } = input;
    const lines = [
        copy.intro(siteName),
        change === "rules" ? copy.rules : copy.changed(change.fixed, change.fresh),
        ...(change === "rules" || change.freshOnFirstRead === 0 ? [] : [copy.firstRead(change.freshOnFirstRead)]),
        copy.counts(counts.high, counts.medium, counts.low),
    ];

    return {
        html: mailHtml(input.locale, {
            blocks: [
                ...lines.map((text) => ({ kind: "p", text }) as const),
                { kind: "action", label: copy.action, url: reportUrl },
                { kind: "note", text: disclaimerFor(input.locale) },
            ],
            heading: copy.heading(siteName),
            preheader: lines[1] ?? "",
            reason: copy.reason(siteName),
            unsubscribe: { label: copy.unsubscribe, url: unsubscribeUrl },
        }),
        subject: change === "rules" ? copy.subjectRules(siteName) : copy.subject(siteName, change.fixed, change.fresh),
        text: `${lines.join("\n")}\n\n${copy.action}:\n${reportUrl}\n\n${disclaimerFor(input.locale)}\n${copy.reason(siteName)}\n${copy.unsubscribe}: ${unsubscribeUrl}\n`,
    };
};

export const resultFailedMail = (input: ResultMailInput): Mail => {
    const copy = COPY[input.locale];
    const { reportUrl, siteName, unsubscribeUrl } = input;

    return {
        html: mailHtml(input.locale, {
            blocks: [
                { kind: "p", text: copy.failed(siteName) },
                { kind: "action", label: copy.failedAction, url: reportUrl },
            ],
            heading: copy.failedHeading(siteName),
            preheader: copy.failed(siteName),
            reason: copy.reason(siteName),
            unsubscribe: { label: copy.unsubscribe, url: unsubscribeUrl },
        }),
        subject: copy.failedSubject(siteName),
        text: `${copy.failed(siteName)}\n\n${copy.failedAction}:\n${reportUrl}\n\n${copy.reason(siteName)}\n${copy.unsubscribe}: ${unsubscribeUrl}\n`,
    };
};
