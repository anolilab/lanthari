import { setupI18n } from "@lingui/core";
import { createMiddleware } from "@tanstack/react-start";

import { dynamicActivate } from "~/lib/intl/client";
import getLocaleFromRequest from "~/lib/intl/server";

/** Picks the request's language, loads its catalog, and hands the `I18n` instance to the router through the request context. */
const linguiMiddleware = createMiddleware({ type: "request" }).server(async ({ next, request }) => {
    const i18n = setupI18n();

    await dynamicActivate(i18n, getLocaleFromRequest(request));

    const result = await next({ context: { i18n } });

    // The page depends on both inputs, so a shared cache must not serve one visitor's language to another.
    result.response.headers.append("Vary", "Accept-Language, Cookie");

    return result;
});

export default linguiMiddleware;
