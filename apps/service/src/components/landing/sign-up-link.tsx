import { Link } from "@tanstack/react-router";
import type { ComponentProps, ReactNode } from "react";

import { useSignUpSearch } from "~/lib/referral";

/** The link to the sign-up page; on a page opened from a referral link it passes the code on. */
export const SignUpLink = (props: Omit<ComponentProps<typeof Link>, "params" | "search" | "to">): ReactNode => {
    const search = useSignUpSearch();

    return <Link {...props} params={{ view: "sign-up" }} search={search} to="/auth/$view" />;
};
