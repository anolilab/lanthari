import { parse } from "cookie-es";

import { localeOfPublicPath } from "~/lib/sections";

import chooseLocale from "./choose-locale";
import { DEFAULT_LOCALE, locales } from "./locales";

/** The locale a request is served in: the language of a blog, comparison, topic or agent page's address, else cookie, then `Accept-Language`, then German. */
const getLocaleFromRequest = (request: Request): string =>
    localeOfPublicPath(new URL(request.url).pathname) ??
    chooseLocale({
        acceptedLanguages: request.headers.get("accept-language") ?? "",
        cookieLocale: parse(request.headers.get("cookie") ?? "")["locale"],
        defaultLocale: DEFAULT_LOCALE,
        supported: Object.keys(locales),
    });

export default getLocaleFromRequest;
