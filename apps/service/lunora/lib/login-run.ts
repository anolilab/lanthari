/**
 * Opens a site's stored login for one run, inside the run's action: the only place besides "Login testen" where the password is in the clear.
 *
 * It lives in memory from `open` to the engine request's body and is gone when the action ends. Every failure on the way is a code, never a
 * text: nothing here puts a credential, the sealed text or an underlying error message into a return value, a log line or an exception.
 */
import { internal } from "#lunora/_generated/internal.js";
import type { ActionCtx } from "#lunora/_generated/server.js";

import { loginPausedMail } from "./alert-mail.js";
import type { EngineLogin, EngineLoginCredentials } from "./engine.js";
import { isLoginLinkAllowed } from "./engine.js";
import { appBaseUrl } from "./env.js";
import { ownersAndAdmins } from "./org-emails.js";
import { open, SECRET_UNREADABLE } from "./secret-box.js";

/** What the action needs of the stored login to open it: the row without a password, and the sealed text. */
export interface StoredLogin {
    address: string;
    loginUrl: string;
    passwordSelector: string | null;
    paths: string[];
    /** Set when the login is paused: the run asks the engine to leave it out. */
    paused: boolean;
    sealed: string;
    submitSelector: string | null;
    successCheck: { kind: "selector" | "url-prefix"; value: string };
    usernameSelector: string | null;
}

/** The site's login as it is sealed: a username and a password in one text. */
const parseSealed = (text: string): { password: string; username: string } | undefined => {
    try {
        const value = JSON.parse(text) as { password?: unknown; username?: unknown };

        return typeof value.password === "string" && value.password !== "" && typeof value.username === "string" && value.username !== "" ? { password: value.password, username: value.username } : undefined;
    } catch {
        return undefined;
    }
};

/** Opens the sealed login for `siteId`, or says why not with a code. The result holds the password: the caller sends it and drops it. */
export const openLogin = async (ctx: ActionCtx, siteId: string, row: StoredLogin): Promise<EngineLoginCredentials | "unreadable"> => {
    const text = await open(ctx, "site-login", siteId, row.sealed);
    const sealed = text === undefined ? undefined : parseSealed(text);

    if (sealed === undefined) {
        // The code only: never the sealed text, and never what was inside.
        ctx.log.warn(SECRET_UNREADABLE, { subjectId: siteId });

        return "unreadable";
    }

    return {
        loginUrl: row.loginUrl,
        password: sealed.password,
        ...(row.passwordSelector === null ? {} : { passwordSelector: row.passwordSelector }),
        ...(row.submitSelector === null ? {} : { submitSelector: row.submitSelector }),
        successCheck: row.successCheck,
        username: sealed.username,
        ...(row.usernameSelector === null ? {} : { usernameSelector: row.usernameSelector }),
    };
};

/**
 * The login a run hands to the engine: the opened details and the paths, the reason the run does not ask for the login, or nothing when the
 * site has none. A password goes only where `isLoginLinkAllowed` allows (https, or loopback in development) and only to an engine that has a
 * secret to check the signature with (an engine without one refuses a request that carries a password).
 */
export const loginForRun = async (ctx: ActionCtx, organizationId: string, siteId: string, link: { isDevelopment: boolean; secret: string | undefined; url: string | undefined }): Promise<EngineLogin | undefined> => {
    const row = await ctx.runQuery(internal.site_logins.forRun, { organizationId, siteId: siteId as never });

    if (row === null) {
        return undefined;
    }

    if (row.paused) {
        return { skipped: "paused" };
    }

    if (!isLoginLinkAllowed(link.url, link.isDevelopment) || link.secret === undefined || link.secret === "") {
        return { skipped: "unsafe-link" };
    }

    const credentials = await openLogin(ctx, siteId, row);

    return credentials === "unreadable" ? { skipped: "unreadable" } : { credentials, paths: row.paths };
};

/**
 * Tells the owners and admins that the step was paused. The caller calls it only for the result that tripped the pause, so it is one mail for
 * each pause. A mail that cannot be sent is logged by code and never stops the run or the test; nothing in it names a credential.
 */
export const noticeLoginPaused = async (ctx: ActionCtx, input: { host: string; organizationId: string; siteId: string }): Promise<void> => {
    try {
        const [{ emails, locales, name }, appUrl] = await Promise.all([ownersAndAdmins(input.organizationId), appBaseUrl(ctx)]);

        for (const to of emails) {
            // The language each person stored; one who never chose gets both.
            const mail = loginPausedMail({ host: input.host, locale: locales?.[to], organizationName: name, settingsUrl: `${appUrl}/sites/${input.siteId}?tab=settings` });

            // eslint-disable-next-line no-await-in-loop, react-doctor/async-await-in-loop -- a handful of owners, one after another, so one failure does not hide the others
            await ctx.runAction(internal.mail.sendEmail, { ...mail, to }).catch(() => undefined);
        }
    } catch {
        ctx.log.warn("login.paused_mail_failed", { organizationId: input.organizationId, subjectId: input.siteId });
    }
};
