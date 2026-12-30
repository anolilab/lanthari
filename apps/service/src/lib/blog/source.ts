// Server only: import this from the handlers of `createServerFn`, never from a component.
import type { BlogLocale, BlogPostSummary } from "./posts";
import { blog } from "~/lib/collections";
import { mdxEntries } from "~/lib/content-path";

import { countWords, findPost, listPosts, readingMinutes } from "./posts";

export interface BlogPost extends BlogPostSummary {
    /** The key of the compiled article in the browser collection (the file name, e.g. `was-ein-check.en.mdx`). */
    path: string;
}

export interface BlogListItem extends BlogPost {
    /** The article's headings in order, with the ids the rendered headings carry, for a list that jumps to them. */
    headings: ReadonlyArray<{ id: string; title: string }>;
    minutes: number;
}

const reads = new Map<string, Promise<Pick<BlogListItem, "headings" | "minutes">>>();

const entries = (): Array<BlogPost & { read: () => Promise<Pick<BlogListItem, "headings" | "minutes">> }> =>
    mdxEntries(blog.entries, (doc, { lang, slug }) => ({
        description: doc.description,
        draft: doc.draft,
        lang,
        path: doc.info.path,
        published: doc.published,
        slug,
        tags: doc.tags,
        title: doc.title,
        ...(doc.author === undefined ? {} : { author: doc.author }),
        ...(doc.updated === undefined ? {} : { updated: doc.updated }),
        read: () => {
            const cached = reads.get(doc.info.path);

            if (cached !== undefined) {
                return cached;
            }

            const pending = (async () => {
                const { contents, headings } = await doc.structuredData();

                return {
                    headings: headings.map((heading) => ({ id: heading.id, title: heading.content })),
                    minutes: readingMinutes(contents.reduce((sum, block) => sum + countWords(block.content), 0)),
                };
            })();

            reads.set(doc.info.path, pending);
            pending.catch(() => {
                if (reads.get(doc.info.path) === pending) {
                    reads.delete(doc.info.path);
                }
            });

            return pending;
        },
    }));

/** The published articles of a language, newest first, each with its reading time and headings. */
export const listBlogPosts = async (locale: BlogLocale): Promise<BlogListItem[]> => {
    const posts = listPosts(entries(), locale);

    return Promise.all(posts.map(async ({ read, ...post }) => ({ ...post, ...(await read()) })));
};

export interface BlogArticle {
    post: BlogListItem;
    /** Whether the other language has the article too, published. */
    twin: boolean;
}

/** The article behind a slug in one language, with its reading time and headings, or `undefined` for an unknown slug. */
export const getBlogPost = async (slug: string, locale: BlogLocale): Promise<BlogArticle | undefined> => {
    const all = entries();
    const found = findPost(all, slug, locale);

    if (found === undefined) {
        return undefined;
    }

    const { read, ...post } = found;

    return { post: { ...post, ...(await read()) }, twin: findPost(all, slug, locale === "en" ? "de" : "en")?.draft === false };
};
