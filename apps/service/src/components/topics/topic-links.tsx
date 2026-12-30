import { Link } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import { AccessibilityIcon, FileTextIcon, GaugeIcon, SearchIcon, ShieldCheckIcon, ShoppingCartIcon } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

import type { BlogLocale } from "~/lib/blog/posts";
import type { TopicId } from "~/lib/topics/entries";
import { TOPIC_SLUGS } from "~/lib/topics/entries";

/** The icon of each topic, the same as the group's icon on the start page. */
export const TOPIC_ICONS: Record<TopicId, LucideIcon> = {
    accessibility: AccessibilityIcon,
    "cookie-banner": ShieldCheckIcon,
    "legal-pages": FileTextIcon,
    search: SearchIcon,
    shop: ShoppingCartIcon,
    technical: GaugeIcon,
};

/** The routes of the section in each language; the English section has its own address, so a link depends on the language of the page it points into. */
const ROUTES = { de: { index: "/pruefen", page: "/pruefen/$slug" }, en: { index: "/en/checks", page: "/en/checks/$slug" } } as const;

export const TopicIndexLink = ({ children, className, locale }: { children: ReactNode; className?: string; locale: BlogLocale }): ReactNode => (
    <Link className={className} to={ROUTES[locale].index}>
        {children}
    </Link>
);

/** The link to a topic page as an element, for the places that take one (`render` of a menu link). */
export const topicLinkElement = (locale: BlogLocale, id: TopicId): ReactElement => <Link params={{ slug: TOPIC_SLUGS[id][locale] }} to={ROUTES[locale].page} />;

/** The link to the index as an element, for the places that take one. */
export const topicIndexElement = (locale: BlogLocale): ReactElement => <Link to={ROUTES[locale].index} />;

export const TopicPageLink = ({ children, className, id, locale }: { children: ReactNode; className?: string; id: TopicId; locale: BlogLocale }): ReactNode => (
    <Link className={className} params={{ slug: TOPIC_SLUGS[id][locale] }} to={ROUTES[locale].page}>
        {children}
    </Link>
);
