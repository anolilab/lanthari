import { useLingui } from "@lingui/react/macro";
import { Link, useLocation } from "@tanstack/react-router";
import type { ComponentProps, ReactNode } from "react";

import { toBlogLocale } from "~/lib/blog/posts";
import { originOfLocation } from "~/lib/check-origin";
import type { PublicPageId } from "~/lib/pages/entries";

/** The routes of the pages in each language. */
const ROUTES = {
    check: { de: "/check", en: "/en/check" },
    "example-report": { de: "/example-report", en: "/en/example-report" },
    home: { de: "/", en: "/en" },
    "ruleset-changes": { de: "/ruleset-changes", en: "/en/ruleset-changes" },
} as const satisfies Record<PublicPageId, Record<"de" | "en", string>>;

/**
 * A link to one of the pages that have an address per language, in the language the visitor reads. One that leads to the free check (its page, or its form on
 * the start page) takes along which kind of page it was on.
 */
export const PageLink = ({ page, ...props }: Omit<ComponentProps<"a">, "href"> & { hash?: string; page: PublicPageId }): ReactNode => {
    const { i18n } = useLingui();
    const checkOrigin = useLocation({ select: originOfLocation });

    return <Link {...props} {...(page === "check" || props.hash === "check" ? { state: { checkOrigin } } : {})} to={ROUTES[page][toBlogLocale(i18n.locale)]} />;
};
