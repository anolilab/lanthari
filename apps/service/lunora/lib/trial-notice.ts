/**
 * The two mails of a trial: on day 11 and on the last day. Each goes once to the owners and admins of the organisation, in
 * the language the organisation was created in. Everything that touches the runtime is passed in, so the rules are
 * testable without a Worker.
 */
import { mailHtml } from "../../src/mail/doc.js";
import { DOWNGRADE_HISTORY_GRACE_DAYS } from "./billing.js";
import type { Mail, SendOnceDeps } from "./send-once.js";
import { sendOnce } from "./send-once.js";
import type { ReminderKind } from "./trial.js";

export type TrialLocale = "de" | "en";

const DAY = {
    de: new Intl.DateTimeFormat("de-DE", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Berlin" }),
    en: new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Berlin" }),
} as const;

export const trialMail = (locale: TrialLocale, kind: ReminderKind, input: { billingUrl: string; endsAt: number; organizationName: string; paidPlansOnSale: boolean }): Mail => {
    const day = DAY[locale].format(input.endsAt);
    const last = kind === "last-day";

    if (locale === "en") {
        const first = last ? `The Pro trial of ${input.organizationName} ends in 24 hours, on ${day}.` : `The Pro trial of ${input.organizationName} ends on ${day}.`;
        const change = input.paidPlansOnSale ? "Without a plan the organisation moves to Free." : "After that the organisation moves to Free.";
        const body = `${change} Sites over its limit are paused, not deleted. Reports older than Free keeps are deleted ${DOWNGRADE_HISTORY_GRACE_DAYS} days after the change; download them before then.`;
        const cta = input.paidPlansOnSale ? "Choose a plan to keep Pro:" : "Pro cannot be bought yet; the paid plans come later. What Free includes:";
        const reason = "You get this message as an owner or admin of the organisation, once for this reminder.";

        return {
            html: mailHtml("en", {
                blocks: [
                    { kind: "p", text: first },
                    { kind: "callout", text: body },
                    { kind: "p", text: cta },
                    { kind: "action", label: input.paidPlansOnSale ? "Choose a plan" : "View plans", url: input.billingUrl },
                ],
                heading: last ? "Your Pro trial ends in 24 hours" : `Your Pro trial ends on ${day}`,
                preheader: change,
                reason,
            }),
            subject: last ? `${input.organizationName}: your Pro trial ends in 24 hours` : `${input.organizationName}: your Pro trial ends on ${day}`,
            text: `${first}\n\n${body} ${cta}\n${input.billingUrl}\n\n${reason}\n`,
        };
    }

    const first = last ? `Der Pro-Test der Organisation ${input.organizationName} endet in 24 Stunden, am ${day}.` : `Der Pro-Test der Organisation ${input.organizationName} endet am ${day}.`;
    const change = input.paidPlansOnSale ? "Ohne Plan wechselt die Organisation auf Free." : "Danach wechselt die Organisation auf Free.";
    const body = `${change} Websites über dem Limit werden pausiert, nicht gelöscht. Berichte, die älter sind als die Aufbewahrungszeit von Free, werden ${DOWNGRADE_HISTORY_GRACE_DAYS} Tage nach dem Wechsel gelöscht; laden Sie sie vorher herunter.`;
    const cta = input.paidPlansOnSale ? "Mit einem Plan bleibt Pro erhalten:" : "Pro lässt sich noch nicht buchen, die bezahlten Pläne kommen später. Was Free enthält:";
    const reason = "Sie erhalten diese Nachricht als Inhaber oder Admin der Organisation, einmal pro Erinnerung.";

    return {
        html: mailHtml("de", {
            blocks: [
                { kind: "p", text: first },
                { kind: "callout", text: body },
                { kind: "p", text: cta },
                { kind: "action", label: input.paidPlansOnSale ? "Plan wählen" : "Pläne ansehen", url: input.billingUrl },
            ],
            heading: last ? "Ihr Pro-Test endet in 24 Stunden" : `Ihr Pro-Test endet am ${day}`,
            preheader: change,
            reason,
        }),
        subject: last ? `${input.organizationName}: Ihr Pro-Test endet in 24 Stunden` : `${input.organizationName}: Ihr Pro-Test endet am ${day}`,
        text: `${first}\n\n${body} ${cta}\n${input.billingUrl}\n\n${reason}\n`,
    };
};

export interface TrialNoticeDeps extends SendOnceDeps<Mail> {
    appUrl: string;
    /** The organisation's name and the addresses of its owners and admins, with the language each one stored. */
    recipients: (organizationId: string) => Promise<{ emails: string[]; locales?: Record<string, TrialLocale>; name: string }>;
}

/** The claim key of one reminder of one trial run: another end date (an extension) is a new trial run and mails again. */
export const reminderKey = (organizationId: string, endsAt: number, kind: ReminderKind): string => `trial:${organizationId}:${endsAt}:${kind}`;

/**
 * Sends one reminder, once. A send that fails before anything went out gives the claim back, so the retry sends it; a
 * partial send is not repeated.
 */
export const notifyTrial = async (
    deps: TrialNoticeDeps,
    input: { endsAt: number; kind: ReminderKind; locale: TrialLocale; organizationId: string; paidPlansOnSale: boolean },
): Promise<{ sent: number }> => {
    const { sent } = await sendOnce(
        deps,
        reminderKey(input.organizationId, input.endsAt, input.kind),
        () => deps.recipients(input.organizationId),
        ({ locales, name }, to) => trialMail(locales?.[to] ?? input.locale, input.kind, { billingUrl: `${deps.appUrl}/settings/billing`, endsAt: input.endsAt, organizationName: name, paidPlansOnSale: input.paidPlansOnSale }),
    );

    return { sent };
};
