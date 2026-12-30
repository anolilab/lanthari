import type { I18n } from "@lingui/core";

import { fetchBlogList } from "~/functions/blog";
import type { BlogLocale } from "~/lib/blog/posts";
import type { BlogListItem } from "~/lib/blog/source";
import { activateLocale } from "~/lib/intl/client";

/** The start page shows the newest articles of its language. */
export const loadLanding = async (i18n: I18n, locale: BlogLocale): Promise<{ posts: BlogListItem[] }> => {
    await activateLocale(i18n, locale);

    return { posts: (await fetchBlogList({ data: locale })).slice(0, 3) };
};
