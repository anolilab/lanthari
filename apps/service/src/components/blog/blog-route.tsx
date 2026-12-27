import type { I18n } from "@lingui/core";
import { Trans, useLingui } from "@lingui/react/macro";
import { notFound } from "@tanstack/react-router";
import { ArrowLeftIcon } from "lucide-react";
import { use } from "react";
import type { ReactNode } from "react";

import { PublicFrame } from "~/components/landing/public-frame";
import { HEADLINE, PAD, PageSheet, SheetHead, SheetTag } from "~/components/landing/page-sheet";
import { fetchBlogList, fetchBlogPost } from "~/functions/blog";
import type { BlogLocale } from "~/lib/blog/posts";
import type { BlogArticle, BlogListItem } from "~/lib/blog/source";
import { blog } from "~/lib/collections";
import { activateLocale } from "~/lib/intl/client";
import { cn } from "~/lib/utils";

import { BLOG_DESCRIPTION } from "./blog-head";
import { BlogIndexLink } from "./blog-links";
import { blogMdxComponents } from "./mdx-map";
import { PostCard } from "./post-card";
import { PostMeta } from "./post-meta";

/** The compiled articles are loaded one by one; the route's loader preloads the one it needs, so the server render and the first paint have it. */
const articles = blog.client();

export const loadBlogIndex = async (i18n: I18n, locale: BlogLocale): Promise<{ posts: BlogListItem[] }> => {
    await activateLocale(i18n, locale);

    return { posts: await fetchBlogList({ data: locale }) };
};

/** The loader of both article routes. A slug without a file in this language is a 404: the two languages are different addresses, with no fallback. */
export const loadBlogPost = async (i18n: I18n, locale: BlogLocale, slug: string): Promise<BlogArticle> => {
    await activateLocale(i18n, locale);

    const found = await fetchBlogPost({ data: { locale, slug } });

    if (found === null) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- TanStack Router's documented way to answer 404
        throw notFound();
    }

    await articles.get(found.post.path)?.preload();

    return found;
};

export function BlogPostRoute({ post }: { post: BlogListItem }): ReactNode {
    const article = articles.get(post.path);
    // Not `article.body`: that stops calling `use()` once loaded, which React reports as an error while hydrating.
    const Content = article && use(article.load()).body;

    return (
        <PublicFrame>
            <PageSheet aria-labelledby="post-h" className={cn(PAD, "grid gap-10 py-12 min-[900px]:py-14")}>
                <header className="grid min-w-0 grid-cols-[minmax(0,1fr)] justify-items-start gap-6">
                    <BlogIndexLink
                        className="text-label inline-flex min-h-9 items-center gap-2 font-semibold underline-offset-[0.2em] hover:underline"
                        locale={post.lang}
                    >
                        <ArrowLeftIcon aria-hidden="true" className="size-4" />
                        <Trans>Alle Artikel</Trans>
                    </BlogIndexLink>
                    {post.tags.length === 0 ? undefined : (
                        <ul className="flex flex-wrap gap-2">
                            {post.tags.map((tag) => (
                                <li key={tag}>
                                    <SheetTag>{tag}</SheetTag>
                                </li>
                            ))}
                        </ul>
                    )}
                    <h1 className={cn(HEADLINE, "max-w-full break-words")} id="post-h">
                        {post.title}
                    </h1>
                    <p className="text-muted-foreground text-lg">
                        {post.description}
                    </p>
                    <PostMeta {...(post.author === undefined ? {} : { author: post.author })} minutes={post.minutes} published={post.published} {...(post.updated === undefined ? {} : { updated: post.updated })} />
                </header>
                <div className="grid gap-x-16 gap-y-10 border-t pt-8 min-[1100px]:grid-cols-[minmax(0,1fr)_15rem]">
                    <div className="min-w-0 [&>:first-child]:mt-0">
                        {Content === undefined ? undefined : <Content components={blogMdxComponents} />}
                    </div>
                    {post.headings.length < 2 ? undefined : (
                        <nav aria-labelledby="post-contents-h" className="hidden min-[1100px]:block">
                            <div className="sticky top-24 grid gap-3">
                                <h2 className="text-label text-muted-foreground font-semibold" id="post-contents-h">
                                    <Trans>Auf dieser Seite</Trans>
                                </h2>
                                <ul className="border-s">
                                    {post.headings.map((heading) => (
                                        <li key={heading.id}>
                                            <a
                                                className="text-body-sm text-muted-foreground hover:text-foreground block py-1.5 ps-4 underline-offset-[0.2em] hover:underline"
                                                href={`#${heading.id}`}
                                            >
                                                {heading.title}
                                            </a>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </nav>
                    )}
                </div>
            </PageSheet>
        </PublicFrame>
    );
}

export function BlogIndexRoute({ posts }: { posts: readonly BlogListItem[] }): ReactNode {
    const { i18n } = useLingui();
    const [newest, ...rest] = posts;

    return (
        <PublicFrame>
            <PageSheet aria-labelledby="blog-h">
                <SheetHead
                    as="h1"
                    dim={<Trans>Was ein Check sieht.</Trans>}
                    id="blog-h"
                    intro={i18n._(BLOG_DESCRIPTION)}
                    tag={<Trans>Artikel</Trans>}
                    title={<Trans>Blog</Trans>}
                />
                {newest === undefined ? (
                    <p className={cn(PAD, "text-muted-foreground border-t py-12")}>
                        <Trans>Noch keine Artikel.</Trans>
                    </p>
                ) : (
                    <>
                        <PostCard post={newest} variant="featured" />
                        {rest.length === 0 ? undefined : (
                            <ul>
                                {rest.map((post) => (
                                    <PostCard key={post.slug} post={post} variant="row" />
                                ))}
                            </ul>
                        )}
                    </>
                )}
            </PageSheet>
        </PublicFrame>
    );
}
