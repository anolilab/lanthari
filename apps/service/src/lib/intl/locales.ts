/** German is the source language of the catalog and the default for a visitor whose browser asks for neither. */
const DEFAULT_LOCALE = "de";

/** The supported locales and the name each one calls itself by. */
const locales = {
    de: "Deutsch",
    en: "English",
} as const;

export { DEFAULT_LOCALE, locales };
