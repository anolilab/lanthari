import pickAcceptedLocale from "./accept-language";

interface LocaleInputs {
    /** The browser's language list: the `Accept-Language` header on the server. */
    acceptedLanguages: string;
    cookieLocale: string | undefined;
    defaultLocale: string;
    supported: ReadonlyArray<string>;
}

/**
 * The one order of precedence: the visitor's own pick (the `locale` cookie, set by the language switch), then the
 * browser's language, then the default. A language read from the header is never written to the cookie.
 */
const chooseLocale = ({ acceptedLanguages, cookieLocale, defaultLocale, supported }: LocaleInputs): string => {
    if (cookieLocale && supported.includes(cookieLocale)) {
        return cookieLocale;
    }

    return pickAcceptedLocale(acceptedLanguages, supported) ?? defaultLocale;
};

export default chooseLocale;
