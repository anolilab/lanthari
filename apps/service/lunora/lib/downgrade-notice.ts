/**
 * The mail the owners and admins of an organisation get at the moment its plan falls to a smaller one (a subscription that ended, a
 * trial that ended, an admin's change): what the change did to the sites, the reports and the stored logins, and where the data can be
 * exported. One mail per change, whatever number of redeliveries or retries follow. It says only what `lib/enforce.ts` did, and carries
 * no site, address, user name or other content of the customer: the organisation's name, plan names, a count and a date.
 *
 * Everything that touches the runtime is passed in, so the rules are testable without a Worker.
 */
import { mailHtml } from "../../src/mail/doc.js";
import { planById } from "../plans.js";
import { DOWNGRADE_HISTORY_GRACE_DAYS } from "./billing.js";
import type { MailLocale } from "./mail-locale.js";
import type { Mail, SendOnceDeps } from "./send-once.js";
import { sendOnce } from "./send-once.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const DAY = new Intl.DateTimeFormat("de-DE", { dateStyle: "long", timeZone: "Europe/Berlin" });
const DAY_EN = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "Europe/Berlin" });

/** Whether `to` is a smaller plan than `from`: the plans are ordered by their price, which follows their reach. */
export const isDowngrade = (from: string, to: string): boolean => planById(to).priceMinor < planById(from).priceMinor;

/** What the change did, as `enforceEffective` knows it right after it ran. */
export interface DowngradeFacts {
    /** When the change took effect (epoch ms): the start of the grace for the reports, `HistoryHold.at`. */
    changedAt: number;
    from: string;
    /** How many stored test logins were erased with it. */
    loginsErased: number;
    /** How many sites it paused. */
    paused: number;
    to: string;
}

/** The claim key of one change: another change of the same organisation, even to the same plan, has another time. */
export const downgradeKey = (organizationId: string, facts: Pick<DowngradeFacts, "changedAt" | "from" | "to">): string => `downgrade:${organizationId}:${facts.changedAt}:${facts.from}:${facts.to}`;

/** German unless the person stored English on their account. */
export const downgradeMail = (input: DowngradeFacts & { exportUrl: string; locale?: MailLocale | undefined; organizationName: string }): Mail => {
    const from = planById(input.from);
    const to = planById(input.to);
    const en = input.locale === "en";
    const day = (epoch: number): string => (en ? DAY_EN : DAY).format(epoch);
    const changed = en
        ? `The plan of ${input.organizationName} changed from ${from.name} to ${to.name} on ${day(input.changedAt)}.`
        : `Der Plan der Organisation ${input.organizationName} hat sich am ${day(input.changedAt)} von ${from.name} auf ${to.name} geändert.`;
    const sites = en
        ? `Sites over the limit of ${to.name} (${String(to.limits.sites)}) are paused, not deleted${input.paused > 0 ? `; affected this time: ${String(input.paused)}` : ""}.`
        : `Websites über dem Limit von ${to.name} (${String(to.limits.sites)}) werden pausiert, nicht gelöscht${input.paused > 0 ? `; dieses Mal betroffen: ${String(input.paused)}` : ""}.`;
    const deleteFrom = input.changedAt + DOWNGRADE_HISTORY_GRACE_DAYS * DAY_MS;
    const history =
        from.limits.historyDays > to.limits.historyDays
            ? en
                ? `Reports older than ${String(to.limits.historyDays)} days are deleted from ${day(deleteFrom)}; download them before then.`
                : `Berichte, die älter sind als ${String(to.limits.historyDays)} Tage, löschen wir ab dem ${day(deleteFrom)}; laden Sie sie bis dahin herunter.`
            : undefined;
    const logins =
        input.loginsErased > 0
            ? en
                ? `The stored login details for areas behind a login were erased at the change because the ${to.name} plan has no logins. They have to be entered again as soon as a plan with logins applies.`
                : `Die gespeicherten Zugangsdaten für Bereiche hinter einem Login wurden beim Wechsel gelöscht, weil der Plan ${to.name} keine Logins enthält. Sie müssen neu eingegeben werden, sobald ein Plan mit Login gilt.`
            : undefined;
    const exportLine = en ? 'You can export your data under Settings in the "Data" area:' : "Ihre Daten können Sie unter Einstellungen im Bereich „Daten“ exportieren:";
    const reason = en ? "You get this message as an owner or admin of the organisation, once per change." : "Sie erhalten diese Nachricht als Inhaber oder Admin der Organisation, einmal pro Wechsel.";
    const lines = [changed, sites, ...(history === undefined ? [] : [history]), ...(logins === undefined ? [] : [logins]), `${exportLine}\n${input.exportUrl}`];

    return {
        html: mailHtml(en ? "en" : "de", {
            blocks: [
                { kind: "p", text: changed },
                {
                    kind: "facts",
                    rows: [
                        { label: en ? "Before" : "Bisher", value: from.name },
                        { label: en ? "Now" : "Jetzt", value: to.name },
                    ],
                },
                { kind: "p", text: sites },
                ...(history === undefined ? [] : [{ kind: "p", text: history } as const]),
                ...(logins === undefined ? [] : [{ kind: "callout", text: logins, title: en ? "Stored login details erased" : "Gespeicherte Zugangsdaten gelöscht" } as const]),
                { kind: "p", text: exportLine },
                { kind: "action", label: en ? "Export data" : "Daten exportieren", url: input.exportUrl },
            ],
            heading: en ? `Plan changed to ${to.name}` : `Plan auf ${to.name} gewechselt`,
            preheader: en ? "What the change means for sites, reports and logins." : "Was der Wechsel für Websites, Berichte und Logins bedeutet.",
            reason,
        }),
        subject: en ? `${input.organizationName}: plan changed to ${to.name}` : `${input.organizationName}: Plan auf ${to.name} gewechselt`,
        text: `${lines.join("\n\n")}\n\n${reason}\n`,
    };
};

export interface DowngradeNoticeDeps extends SendOnceDeps<Mail> {
    appUrl: string;
    /** The organisation's name and the addresses of its owners and admins, with the language each one stored. */
    recipients: (organizationId: string) => Promise<{ emails: string[]; locales?: Record<string, MailLocale>; name: string }>;
}

/**
 * Mails the change once. A change that is not a downgrade sends nothing. A send that fails before anything went out gives the claim
 * back, so the retry sends it; a partial send is not repeated.
 */
export const notifyDowngrade = async (deps: DowngradeNoticeDeps, organizationId: string, facts: DowngradeFacts): Promise<{ sent: number }> => {
    if (!isDowngrade(facts.from, facts.to)) {
        return { sent: 0 };
    }

    const { sent } = await sendOnce(
        deps,
        downgradeKey(organizationId, facts),
        () => deps.recipients(organizationId),
        ({ locales, name }, to) => downgradeMail({ ...facts, exportUrl: `${deps.appUrl}/settings/data`, locale: locales?.[to], organizationName: name }),
    );

    return { sent };
};
