import type { I18n, Messages } from "@lingui/core";

import { locales } from "./locales";

const catalogLoaders: Record<string, (() => Promise<{ messages: Messages }>) | undefined> = {
    de: async () => import("../../locales/de/messages.po"),
    en: async () => import("../../locales/en/messages.po"),
};

/** Loads just the catalog that is needed and activates it. */
const dynamicActivate = async (i18n: I18n, locale: string): Promise<void> => {
    const loadCatalog = catalogLoaders[locale];

    if (!loadCatalog) {
        throw new Error(`No message catalog for locale "${locale}"`);
    }

    const { messages } = await loadCatalog();

    i18n.loadAndActivate({ locale, messages });
};

/**
 * The address, not the visitor's cookie, picks the language of a comparison, topic or agent page. The server middleware already reads it; a
 * client-side navigation (the language switch, then Back) does not pass through it, so the loaders activate the catalog themselves.
 */
const activateLocale = async (i18n: I18n, locale: string): Promise<void> => {
    if (i18n.locale !== locale) {
        await dynamicActivate(i18n, locale);
    }
};

export { activateLocale, dynamicActivate, locales };
