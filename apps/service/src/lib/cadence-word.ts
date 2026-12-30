import { msg } from "@lingui/core/macro";

/** The words for how often a website is checked, for `i18n._()`. */
export const CADENCE_WORD = { daily: msg`täglich`, monthly: msg`monatlich`, weekly: msg`wöchentlich` } as const;
