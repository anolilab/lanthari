import { isSafeRedirect } from "../../lunora/auth-ui/core";

/** The auth pages a person who is already signed in has no use for. The others (sign out, reset a password, accept an invitation, ...) stay reachable. */
const VIEWS_FOR_SIGNED_OUT: ReadonlySet<string> = new Set(["sign-in", "sign-up"]);

/** Where the app sends a person who is signed in when they open its dashboard. */
export const SIGNED_IN_HOME = "/dashboard";

/**
 * Where to send someone who opened an auth page while signed in: to the address they were on their way to (`redirectTo`, only a path of this
 * site: the same check the auth kit makes), else the dashboard; `undefined` for them to stay on the page.
 *
 * `reason` is set by the app's own sign-in redirect when the server refused a person the client believed to be signed in (a session that
 * ended on the server). Sending that person back would bounce them between the two pages, so they stay and sign in again.
 */
export const signedInTarget = ({ hasSession, reason, redirectTo, view }: { hasSession: boolean; reason?: string | undefined; redirectTo?: string | undefined; view: string }): string | undefined => {
    if (!hasSession || reason !== undefined || !VIEWS_FOR_SIGNED_OUT.has(view)) {
        return undefined;
    }

    return redirectTo !== undefined && isSafeRedirect(redirectTo) ? redirectTo.trim() : SIGNED_IN_HOME;
};
