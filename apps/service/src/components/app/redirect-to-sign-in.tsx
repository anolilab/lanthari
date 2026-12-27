import { Navigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";

/**
 * A visitor who is not signed in goes to the sign-in page, which brings them back to the address they asked for. The address is
 * read once, when this first shows: read on every render it would follow the redirect itself and nest into the next one.
 *
 * `refused` is for a person the client still believes to be signed in but whom the server turned away: the sign-in page then leaves them
 * on it (`reason=refused`) instead of sending them straight back here, which would bounce them between the two pages.
 */
export const RedirectToSignIn = ({ refused = false }: { refused?: boolean }): ReactNode => {
    const router = useRouter();
    const [href] = useState(() => router.state.location.href);

    return <Navigate params={{ view: "sign-in" }} replace search={{ redirectTo: href, ...(refused ? { reason: "refused" } : {}) }} to="/auth/$view" />;
};
