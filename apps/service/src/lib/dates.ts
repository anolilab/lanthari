import type { I18n } from "@lingui/core";

/** `TT.MM.JJJJ` in German time (Europe/Berlin), written the way the page's language writes it. */
export const formatDate = (value: Date | number | string, i18n: I18n): string =>
    i18n.date(new Date(value), { day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin", year: "numeric" });

export const formatDateTime = (value: Date | number | string, i18n: I18n): string => i18n.date(new Date(value), { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });
