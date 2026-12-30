/** Words and rules of the platform admin view that need no React: tabs, dates, what a refusal says, suspension lengths. */
import type { I18n, MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";

export const ADMIN_TABS = ["nutzer", "organisationen", "abos", "partner", "pruefung", "kennzahlen"] as const;

export type AdminTab = (typeof ADMIN_TABS)[number];

/** The tab named in the URL; anything else is the first. */
export const parseAdminTab = (value: unknown): AdminTab => ADMIN_TABS.find((tab) => tab === value) ?? "nutzer";

/** Date and time in German time (Europe/Berlin), written the way the page's language writes them. */
export const formatAdminDate = (value: Date | number | string, i18n: I18n): string =>
    i18n.date(new Date(value), { day: "2-digit", hour: "2-digit", hourCycle: "h23", minute: "2-digit", month: "2-digit", timeZone: "Europe/Berlin", year: "numeric" });

/** How long a suspension runs: forever until lifted, or a number of seconds from now. */
export const SUSPENSION_LENGTHS: ReadonlyArray<{ id: string; label: MessageDescriptor; seconds?: number }> = [
    { id: "open", label: msg`Bis ich sie aufhebe` },
    { id: "day", label: msg`1 Tag`, seconds: 24 * 60 * 60 },
    { id: "week", label: msg`7 Tage`, seconds: 7 * 24 * 60 * 60 },
    { id: "month", label: msg`30 Tage`, seconds: 30 * 24 * 60 * 60 },
];

/** The subscription states `@lunora/payment` reports, in words. An unknown one is shown as it comes. */
const SUBSCRIPTION_STATE: Record<string, MessageDescriptor> = {
    active: msg`aktiv`,
    canceled: msg`gekündigt`,
    past_due: msg`Zahlung überfällig`,
    paused: msg`pausiert`,
    trialing: msg`Testphase`,
};

export const subscriptionStateLabel = (state: string, i18n: I18n): string => {
    const known = Object.hasOwn(SUBSCRIPTION_STATE, state) ? SUBSCRIPTION_STATE[state] : undefined;

    return known ? i18n._(known) : state;
};

/** The shape of a failed better-auth call. */
export interface AdminFailure {
    code?: string | undefined;
    message?: string | undefined;
    status?: number | undefined;
}

/** A refusal for lack of rights (or of a session), as opposed to a call that failed. */
export const isRefusal = (failure: AdminFailure | null | undefined): boolean => failure?.status === 401 || failure?.status === 403;

const BY_CODE: Record<string, MessageDescriptor> = {
    BANNED_USER: msg`Diese Person ist gesperrt.`,
    YOU_ARE_NOT_ALLOWED_TO_BAN_USERS: msg`Dafür fehlt dir die Berechtigung.`,
    YOU_ARE_NOT_ALLOWED_TO_IMPERSONATE_USERS: msg`Dafür fehlt dir die Berechtigung.`,
    YOU_ARE_NOT_ALLOWED_TO_LIST_USERS: msg`Dafür fehlt dir die Berechtigung.`,
    YOU_CANNOT_BAN_YOURSELF: msg`Du kannst dich nicht selbst sperren.`,
    YOU_CANNOT_IMPERSONATE_ADMINS: msg`Als andere Admins kannst du dich nicht anmelden.`,
};

/** What a failed better-auth call says to a person, in the active language. */
export const adminErrorMessage = (failure: AdminFailure | null | undefined, i18n: I18n): string => {
    const known = failure?.code && Object.hasOwn(BY_CODE, failure.code) ? BY_CODE[failure.code] : undefined;

    return i18n._(known ?? msg`Das hat nicht geklappt. Versuche es noch einmal.`);
};
