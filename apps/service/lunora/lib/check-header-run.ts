/**
 * Opens a site's check header for one run, inside the run's action: the only place besides `check-header.get` and `rotate` where the value is in
 * the clear. It lives in memory from `open` to the engine request's body and is gone when the action ends. The visits that carry it: a verified site's check, its
 * accessibility batches and its login test (`site-logins.ts`, `test`). The proof of the domain (`lib/verify.ts`) does not, on purpose: it runs before a value can exist and
 * it is what shows the person controls the site, so what it fetches must not depend on a header only the owner could have let through.
 *
 * A failure on the way never fails the check: the run goes on without the header and the log gets a fixed code, never the sealed text or a value.
 * A header is sent only for a verified site (`check-header.current` answers a site that is not verified with nothing), only to an engine that
 * checks the request's signature, and only over a link that may carry a secret (`isLoginLinkAllowed`, the rule of a stored password).
 */
import { internal } from "#lunora/_generated/internal.js";
import type { ActionCtx } from "#lunora/_generated/server.js";

import type { CheckHeader } from "./check-header.js";
import { checkHeaderOf, SEAL_KIND } from "./check-header.js";
import { isLoginLinkAllowed } from "./engine.js";
import { open, SECRET_UNREADABLE } from "./secret-box.js";

/** The fixed code logged when the value could not be read or the lookup failed. */
export const CHECK_HEADER_SKIPPED = "check_header.skipped";

/** The fixed code logged when an engine's answer carried the value back: it is taken out before anything is stored. */
export const CHECK_HEADER_ECHOED = "check_header.echoed";

/** What stands where the value was. */
export const CHECK_HEADER_PLACEHOLDER = "[Wert entfernt]";

/**
 * `value` with every copy of the header's value replaced by a fixed placeholder, for what an engine answers: a site that reflects request headers into its
 * pages could have the engine quote the value in an excerpt, a reason or a timeline, and none of that may be stored. The value is of base64url characters, so
 * replacing it in the JSON text leaves the JSON valid. `onEcho` gets the fixed code, once, when a copy was found. Without a header the value comes back as it is.
 */
export const withoutCheckHeader = <T>(value: T, header: CheckHeader | undefined, onEcho: (code: string) => void): T => {
    const text = header === undefined ? undefined : JSON.stringify(value);

    if (header === undefined || text === undefined || !text.includes(header.value)) {
        return value;
    }

    onEcho(CHECK_HEADER_ECHOED);

    return JSON.parse(text.replaceAll(header.value, CHECK_HEADER_PLACEHOLDER)) as T;
};

/**
 * The header a verified check sends along, or `undefined` for a site with none (it was never asked for), a site that is not verified, a link that
 * must not carry a secret, an engine without a secret, or any failure. A run does not make the value: only the owner's first look at it does,
 * so nothing leaves for a site whose owner has not chosen to use it.
 */
export const checkHeaderForRun = async (ctx: ActionCtx, organizationId: string, siteId: string, link: { isDevelopment: boolean; secret: string | undefined; url: string | undefined }): Promise<CheckHeader | undefined> => {
    try {
        if (!isLoginLinkAllowed(link.url, link.isDevelopment) || link.secret === undefined || link.secret === "") {
            return undefined;
        }

        const found = await ctx.runQuery(internal.check_header.current, { organizationId, siteId: siteId as never });

        if (found.state !== "stored") {
            return undefined;
        }

        const header = checkHeaderOf(await open(ctx, SEAL_KIND, siteId, found.sealed));

        if (header === undefined) {
            // The code only: never the sealed text, and never what was inside.
            ctx.log.warn(SECRET_UNREADABLE, { subjectId: siteId });
        }

        return header;
    } catch {
        ctx.log.warn(CHECK_HEADER_SKIPPED, { subjectId: siteId });

        return undefined;
    }
};
