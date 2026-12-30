import { useSearch } from "@tanstack/react-router";

import { useSiteFlags } from "~/hooks/use-site-flags";
import { isCode } from "../../lunora/lib/referral";

/**
 * The sign-up link's query while the page was opened from a referral link (`/?ref=<code>`), else none. The code travels in
 * the link only, with nothing stored in the browser: `redirectTo` carries it through sign-up, the verification mail and sign-in
 * to the organisation page, and the page that creates the organisation sends it with the request (`lunora/auth-ui`). None while the programme
 * is off (`REFERRALS_ENABLED`).
 */
export const useSignUpSearch = (): { redirectTo: string; ref: string } | undefined => {
    const { ref } = useSearch({ strict: false }) as { ref?: unknown };
    const { referralsEnabled } = useSiteFlags();

    return referralsEnabled && isCode(ref) ? { redirectTo: `/auth/organizations?ref=${ref}`, ref } : undefined;
};
