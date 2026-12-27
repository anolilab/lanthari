import { createServerFn } from "@tanstack/react-start";

import { localeInput, localeSlugInput } from "~/lib/blog/posts";
import { getBlogPost, listBlogPosts } from "~/lib/blog/source";

/** The published articles of a language, newest first. The articles live in the build, so this reads no database. */
export const fetchBlogList = createServerFn({ method: "GET" })
    .validator(localeInput)
    .handler(async ({ data: locale }) => listBlogPosts(locale));

/** One article in one language, or `null` when the slug is unknown. */
export const fetchBlogPost = createServerFn({ method: "GET" })
    .validator(localeSlugInput)
    .handler(async ({ data: { locale, slug } }) => (await getBlogPost(slug, locale)) ?? null);
