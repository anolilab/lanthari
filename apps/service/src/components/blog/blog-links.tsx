import { Link } from "@tanstack/react-router";
import type { ReactElement, ReactNode } from "react";

import type { BlogLocale } from "~/lib/blog/posts";

/** The routes of the blog in each language; the English blog has its own address, so a link depends on the language of the page it points into. */
const ROUTES = { de: { index: "/blog", page: "/blog/$slug" }, en: { index: "/en/blog", page: "/en/blog/$slug" } } as const;

export const BlogIndexLink = ({ children, className, locale }: { children: ReactNode; className?: string; locale: BlogLocale }): ReactNode => (
    <Link className={className} to={ROUTES[locale].index}>
        {children}
    </Link>
);

/** The link to the list of articles as an element, for the places that take one (`render` of a menu link). */
export const blogIndexElement = (locale: BlogLocale): ReactElement => <Link to={ROUTES[locale].index} />;

export const BlogPostLink = ({ children, className, locale, slug }: { children: ReactNode; className?: string; locale: BlogLocale; slug: string }): ReactNode => (
    <Link className={className} params={{ slug }} to={ROUTES[locale].page}>
        {children}
    </Link>
);
