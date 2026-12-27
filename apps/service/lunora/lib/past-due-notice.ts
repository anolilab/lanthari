/**
 * The mail the owners and admins of an organisation get when a payment fails (plan 009, Part 10): what happened, until
 * when the plan stays, and where to fix it. One mail per billing incident, whatever number of webhook redeliveries or
 * provider retries follow. The incident is a subscription that is past due for one paid period; a recovered payment and a
 * later failure are a new incident.
 *
 * Everything that touches the runtime is passed in, so the rules are testable without a Worker.
 */
import { DOWNGRADE_HISTORY_GRACE_DAYS, GRACE_MS } from "./billing.js";
import type { Half } from "./mail-halves.js";
import { halves } from "./mail-halves.js";
import type { MailLocale } from "./mail-locale.js";
import type { Mail, SendOnceDeps } from "./send-once.js";
import { sendOnce } from "./send-once.js";

interface PastDueSubscription {
    currentPeriodEnd?: number;
    id: string;
    priceId: string;
    state: string;
}

export interface Notice {
    /** When the plan falls back to Free, or `undefined` when the provider gave no period end (no grace applies). */
    graceEndsAt?: number;
    key: string;
    priceId: string;
}

/** The first past-due subscription of the organisation as an incident, or `null` when none is past due. */
export const pastDueNotice = (organizationId: string, subscriptions: readonly PastDueSubscription[]): Notice | null => {
    const subscription = subscriptions.find((entry) => entry.state === "past_due");

    if (subscription === undefined) {
        return null;
    }

    const { currentPeriodEnd } = subscription;

    return {
        graceEndsAt: currentPeriodEnd === undefined ? undefined : currentPeriodEnd + GRACE_MS,
        key: `${organizationId}:${subscription.id}:${currentPeriodEnd ?? 0}`,
        priceId: subscription.priceId,
    };
};

/** better-auth joins several roles with commas (`"admin,owner"`). */
export const isOwnerOrAdmin = (role: string): boolean => role.split(",").some((entry) => ["admin", "owner"].includes(entry.trim()));

const DAY_DE = new Intl.DateTimeFormat("de-DE", { dateStyle: "long", timeZone: "Europe/Berlin" });
const DAY_EN = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "Europe/Berlin" });
const day = (epoch: number): string => DAY_DE.format(epoch);
const dayEn = (epoch: number): string => DAY_EN.format(epoch);

/**
 * German, then English: the mail goes to every owner and admin, whose languages are not known here. The subject stays
 * German, the language of the product, with the English reason after it.
 */
export const pastDueMail = (input: { billingUrl: string; graceEndsAt?: number; hasLogins?: boolean; locale?: MailLocale | undefined; organizationName: string; planName: string }): Mail => {
    const consequence =
        input.graceEndsAt === undefined
            ? "Der Tarif ist deshalb auf Free zurückgestellt."
            : `Bis zum ${day(input.graceEndsAt)} bleibt der Tarif ${input.planName} unverändert bestehen. Ist die Zahlung bis dahin nicht beglichen, wechselt die Organisation auf Free. Websites über dem Limit werden pausiert, nicht gelöscht. Berichte, die älter sind als die Aufbewahrungszeit von Free, werden ${DOWNGRADE_HISTORY_GRACE_DAYS} Tage nach dem Wechsel gelöscht; laden Sie sie vorher herunter.${input.hasLogins === true ? " Die gespeicherten Zugangsdaten für Bereiche hinter einem Login werden beim Wechsel gelöscht und müssen neu eingegeben werden." : ""}`;
    const consequenceEn =
        input.graceEndsAt === undefined
            ? "The organisation is therefore back on the Free plan."
            : `The ${input.planName} plan stays as it is until ${dayEn(input.graceEndsAt)}. If the payment is not settled by then, the organisation moves to Free. Sites over its limit are paused, not deleted. Reports older than Free keeps are deleted ${DOWNGRADE_HISTORY_GRACE_DAYS} days after the change; download them before then.${input.hasLogins === true ? " The stored login details for areas behind a login are erased at the change and have to be entered again." : ""}`;

    const de: Half = {
        action: { label: "Zahlungsmittel prüfen", linkLabel: "Zahlungsmittel prüfen oder aktualisieren", url: input.billingUrl },
        body: [
            { kind: "p", text: `Die letzte Zahlung für den Tarif ${input.planName} der Organisation ${input.organizationName} ist fehlgeschlagen.` },
            { kind: "callout", text: consequence },
        ],
        lead: "Zahlungsmittel prüfen oder aktualisieren können Sie hier:",
        heading: `Zahlung für ${input.planName} fehlgeschlagen`,
        preheader: "Zahlungsmittel prüfen.",
        reason: "Sie erhalten diese Nachricht als Inhaber oder Admin der Organisation, einmal pro fehlgeschlagener Zahlung.",
        subject: `${input.organizationName}: Zahlung für ${input.planName} fehlgeschlagen`,
        text: `Die letzte Zahlung für den Tarif ${input.planName} der Organisation ${input.organizationName} ist fehlgeschlagen.\n\n${consequence}\n\nZahlungsmittel prüfen oder aktualisieren können Sie hier:\n${input.billingUrl}\n\nSie erhalten diese Nachricht als Inhaber oder Admin der Organisation, einmal pro fehlgeschlagener Zahlung.\n`,
    };
    const en: Half = {
        action: { label: "Check the payment method", linkLabel: "Check or update the payment method", url: input.billingUrl },
        body: [
            { kind: "p", text: `The latest payment for the ${input.planName} plan of ${input.organizationName} failed.` },
            { kind: "callout", text: consequenceEn },
        ],
        lead: "Check or update the payment method here:",
        heading: `Payment for ${input.planName} failed`,
        preheader: "Check the payment method.",
        reason: "You get this message as an owner or admin of the organisation, once per failed payment.",
        subject: `${input.organizationName}: payment for ${input.planName} failed`,
        text: `The latest payment for the ${input.planName} plan of ${input.organizationName} failed.\n\n${consequenceEn}\n\nCheck or update the payment method here:\n${input.billingUrl}\n\nYou get this message as an owner or admin of the organisation, once per failed payment.\n`,
    };

    return halves(input.locale, de, en, { preheader: "Zahlungsmittel prüfen. Payment failed, please check the payment method.", subject: `${input.organizationName}: Zahlung für ${input.planName} fehlgeschlagen / payment failed` });
};

export interface NoticeDeps extends SendOnceDeps<Mail> {
    appUrl: string;
    listSubscriptions: (organizationId: string) => Promise<readonly PastDueSubscription[]>;
    /** Whether the plan the price belongs to includes logins for sites: the mail then says they are erased with the plan. */
    includesLogins?: (priceId: string) => boolean;
    planName: (priceId: string) => string;
    /** The organisation's name and the addresses of its owners and admins, with the language each one stored. */
    recipients: (organizationId: string) => Promise<{ emails: string[]; locales?: Record<string, MailLocale>; name: string }>;
}

/**
 * Mails the organisation's owners and admins about a payment that has just failed, once per incident. A send that fails
 * before anything went out gives the claim back, so the provider's retry sends it; a partial send is not repeated.
 */
export const notifyPastDue = async (deps: NoticeDeps, organizationId: string): Promise<{ sent: number }> => {
    const notice = pastDueNotice(organizationId, await deps.listSubscriptions(organizationId));

    if (notice === null) {
        return { sent: 0 };
    }

    const { sent } = await sendOnce(
        deps,
        notice.key,
        () => deps.recipients(organizationId),
        ({ locales, name }, to) =>
            pastDueMail({
                billingUrl: `${deps.appUrl}/settings/billing`,
                graceEndsAt: notice.graceEndsAt,
                hasLogins: deps.includesLogins?.(notice.priceId) === true,
                locale: locales?.[to],
                organizationName: name,
                planName: deps.planName(notice.priceId),
            }),
    );

    return { sent };
};
