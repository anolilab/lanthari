import { SERVICE_NAME, SITE_URL } from "~/brand";

/** The one address of a page, without language or query, so every variant of it counts as the same page. */
export const canonicalLink = (path: string): { href: string; rel: "canonical" } => ({ href: `${SITE_URL}${path}`, rel: "canonical" });

/** The language versions of a page for `<head>`: one link per language and `x-default` pointing at the German one. */
export const alternateLinks = (paths: { de: string; en: string }): Array<{ href: string; hrefLang: string; rel: "alternate" }> => [
    { href: `${SITE_URL}${paths.de}`, hrefLang: "de", rel: "alternate" },
    { href: `${SITE_URL}${paths.en}`, hrefLang: "en", rel: "alternate" },
    { href: `${SITE_URL}${paths.de}`, hrefLang: "x-default", rel: "alternate" },
];

/** The address, image and card for a link shared in a chat or a feed. The image is one for the whole site. */
export const shareMeta = (path: string): Array<Record<string, string>> => [
    { content: `${SITE_URL}${path}`, property: "og:url" },
    { content: `${SITE_URL}/og.png`, property: "og:image" },
    { content: "1200", property: "og:image:width" },
    { content: "630", property: "og:image:height" },
    { content: "summary_large_image", name: "twitter:card" },
    { content: `${SITE_URL}/og.png`, name: "twitter:image" },
];

/** Keeps a page out of search results while its links still count. */
export const NOINDEX = { content: "noindex, follow", name: "robots" } as const;

/** Keeps a page out of search results and its links out of the crawl: sign-in steps, invitations and shared reports. */
export const NOINDEX_NOFOLLOW = { content: "noindex, nofollow", name: "robots" } as const;

/** The head of a public page: title, description, the Open Graph tags and the share card for its address `path`. `locale` is the language of the text. */
export const pageMeta = ({
    description,
    locale,
    noindex = false,
    path,
    title,
    type = "website",
}: {
    description: string;
    locale: string;
    noindex?: boolean;
    path: string;
    title: string;
    type?: "article" | "website";
}): Array<Record<string, string>> => [
    { title },
    { content: description, name: "description" },
    { content: title, property: "og:title" },
    { content: description, property: "og:description" },
    { content: type, property: "og:type" },
    { content: SERVICE_NAME, property: "og:site_name" },
    { content: locale === "en" ? "en_US" : "de_DE", property: "og:locale" },
    ...shareMeta(path),
    ...(noindex ? [NOINDEX] : []),
];

/** A `<script type="application/ld+json">` entry for a page's `scripts`. */
export const jsonLdScript = (data: Record<string, unknown>): { children: string; type: string } => ({
    children: JSON.stringify(data),
    type: "application/ld+json",
});
