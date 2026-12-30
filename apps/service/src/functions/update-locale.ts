import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { serialize } from "cookie-es";

import { locales } from "~/lib/intl/locales";

/** Stores the visitor's own choice of language. The cookie is written only on this explicit act, never from the browser's language. A signed-in person's pick is also kept on their account (`useLocaleChange`). */
const updateLocale = createServerFn({ method: "POST" })
    .validator((locale: string) => {
        if (!Object.hasOwn(locales, locale)) {
            throw new Error(`Unsupported locale "${locale}"`);
        }

        return locale;
    })
    .handler(({ data }) => {
        setResponseHeader("Set-Cookie", serialize("locale", data, { path: "/", sameSite: "lax" }));
    });

export default updateLocale;
