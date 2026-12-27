/**
 * The monthly report a client gets by mail: the counts of the latest check of the month, what changed since the previous
 * report, the five most serious open observations and, where the plan has share links, a link to the report. German or English by
 * the site's language. Wording is observation, not advice.
 */
import { mailHtml } from "../../src/mail/doc.js";
import { SEVERITY } from "./alert-mail.js";
import type { Severity } from "./findings.js";
import { monthLabel } from "./report-schedule.js";
import type { Mail } from "./send-once.js";

export interface ClientReportInput {
    /** The agency's name where the plan has a white label; the sender otherwise. */
    agencyName: string | null;
    /** The organisation has its own branding: the HTML carries the agency's name where there is one, and nothing of the service's. */
    unbranded?: boolean;
    counts: { high: number; low: number; medium: number };
    /** Against the previous report; `undefined` when there is none to compare with, `"rules"` when the rules changed since. */
    change: { fixed: number; fresh: number } | "rules" | undefined;
    locale: "de" | "en";
    month: string;
    /** Up to five open observations, most serious first. */
    open: readonly { severity: Severity; title: string }[];
    /** The share link to the latest report; absent on a plan without share links. */
    reportUrl: string | undefined;
    siteName: string;
    unsubscribeUrl: string;
}

const COPY = {
    de: {
        changed: (fixed: number, fresh: number): string => `Seit dem letzten Bericht: ${fixed === 1 ? "1 Beobachtung ist nicht mehr zu sehen" : `${fixed} Beobachtungen sind nicht mehr zu sehen`}, ${fresh === 1 ? "1 ist neu" : `${fresh} sind neu`}.`,
        counts: (high: number, medium: number, low: number): string => `Die letzte Prüfung des Monats hat ${high} Beobachtungen mit hohem, ${medium} mit mittlerem und ${low} mit niedrigem Schweregrad ergeben.`,
        disclaimer: "Das sind Beobachtungen einer automatischen Prüfung, keine Rechtsberatung.",
        intro: (site: string, month: string): string => `Der Monatsbericht für ${site}, ${month}.`,
        link: "Den vollständigen Bericht mit Grundlage und Empfehlung gibt es hier:",
        noOpen: "Es sind keine offenen Beobachtungen übrig.",
        openHead: (count: number): string => (count === 1 ? "Die offene Beobachtung mit dem höchsten Schweregrad:" : `Die ${count} offenen Beobachtungen mit dem höchsten Schweregrad:`),
        rules: "Das Regelwerk hat sich seit dem letzten Bericht geändert; ein Vergleich mit dem Vormonat sagt deshalb wenig.",
        sentBy: (agency: string): string => `Dieser Bericht kommt von ${agency}.`,
        subject: (site: string, month: string): string => `${site}: Monatsbericht ${month}`,
        unsubscribe: "Diesen Monatsbericht abbestellen:",
    },
    en: {
        changed: (fixed: number, fresh: number): string => `Since the last report: ${fixed === 1 ? "1 observation is no longer seen" : `${fixed} observations are no longer seen`}, ${fresh === 1 ? "1 is new" : `${fresh} are new`}.`,
        counts: (high: number, medium: number, low: number): string => `The last check of the month found ${high} observations of high, ${medium} of medium and ${low} of low severity.`,
        disclaimer: "These are observations from an automated check, not legal advice.",
        intro: (site: string, month: string): string => `The monthly report for ${site}, ${month}.`,
        link: "The full report with basis and recommendation:",
        noOpen: "No open observations are left.",
        openHead: (count: number): string => (count === 1 ? "The open observation with the highest severity:" : `The ${count} open observations with the highest severity:`),
        rules: "The rules changed since the last report, so a comparison with the month before says little.",
        sentBy: (agency: string): string => `This report comes from ${agency}.`,
        subject: (site: string, month: string): string => `${site}: monthly report ${month}`,
        unsubscribe: "Unsubscribe from this monthly report:",
    },
} as const;

const clientReportText = (input: ClientReportInput): Mail => {
    const copy = COPY[input.locale];
    const month = monthLabel(input.locale, input.month);
    const change = input.change === undefined ? [] : [input.change === "rules" ? copy.rules : copy.changed(input.change.fixed, input.change.fresh)];
    const open = input.open.length === 0 ? [copy.noOpen] : [copy.openHead(input.open.length), ...input.open.map((entry) => `- ${entry.title} (${SEVERITY[input.locale][entry.severity]})`)];
    const text = [
        copy.intro(input.siteName, month),
        ...(input.agencyName ? [copy.sentBy(input.agencyName)] : []),
        "",
        copy.counts(input.counts.high, input.counts.medium, input.counts.low),
        ...change,
        "",
        ...open,
        ...(input.reportUrl ? ["", copy.link, input.reportUrl] : []),
        "",
        copy.disclaimer,
        `${copy.unsubscribe} ${input.unsubscribeUrl}`,
        "",
    ].join("\n");

    return { subject: copy.subject(input.siteName, month), text };
};

export const clientReportMail = (input: ClientReportInput): Mail => {
    const mail = clientReportText(input);
    const copy = COPY[input.locale];
    const month = monthLabel(input.locale, input.month);

    return {
        ...mail,
        html: mailHtml(input.locale, {
            blocks: [
                { kind: "p", text: copy.intro(input.siteName, month) },
                {
                    kind: "counts",
                    items: [
                        { count: input.counts.high, severity: "high" },
                        { count: input.counts.medium, severity: "medium" },
                        { count: input.counts.low, severity: "low" },
                    ],
                },
                { kind: "p", text: copy.counts(input.counts.high, input.counts.medium, input.counts.low) },
                ...(input.change === undefined ? [] : [{ kind: "p", text: input.change === "rules" ? copy.rules : copy.changed(input.change.fixed, input.change.fresh) } as const]),
                ...(input.open.length === 0
                    ? [{ kind: "p", text: copy.noOpen } as const]
                    : [{ kind: "label", text: copy.openHead(input.open.length) } as const, { kind: "findings", items: input.open.map((entry) => ({ severity: entry.severity, title: entry.title })) } as const]),
                ...(input.reportUrl === undefined ? [] : [{ kind: "action", label: input.locale === "de" ? "Vollständigen Bericht öffnen" : "Open the full report", url: input.reportUrl } as const]),
                { kind: "note", text: copy.disclaimer },
            ],
            heading: input.locale === "de" ? `Monatsbericht ${month}` : `Monthly report ${month}`,
            preheader: copy.counts(input.counts.high, input.counts.medium, input.counts.low),
            reason: input.agencyName
                ? copy.sentBy(input.agencyName)
                : input.locale === "de"
                  ? `Du erhältst diesen Monatsbericht, weil Du als Kontakt für ${input.siteName} eingetragen bist.`
                  : `You get this monthly report because you are a contact for ${input.siteName}.`,
            sender: input.agencyName ?? (input.unbranded === true ? "" : null),
            unsubscribe: { label: copy.unsubscribe.replace(/:$/u, ""), url: input.unsubscribeUrl },
        }),
    };
};
