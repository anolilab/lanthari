import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import type { BlogLocale } from "~/lib/blog/posts";

/** The routes of the section in each language; the English section has its own address, so a link depends on the language of the page it points into. */
const ROUTES = { de: { index: "/vergleich", page: "/vergleich/$slug" }, en: { index: "/en/compare", page: "/en/compare/$slug" } } as const;

export const ComparisonIndexLink = ({ children, className, locale }: { children: ReactNode; className?: string; locale: BlogLocale }): ReactNode => (
    <Link className={className} to={ROUTES[locale].index}>
        {children}
    </Link>
);

export const ComparisonPageLink = ({
    children,
    className,
    locale,
    slug,
}: {
    children: ReactNode;
    className?: string;
    locale: BlogLocale;
    slug: string;
}): ReactNode => (
    <Link className={className} params={{ slug }} to={ROUTES[locale].page}>
        {children}
    </Link>
);
