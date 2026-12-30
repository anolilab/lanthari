import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { BlogIndexLink } from "~/components/blog/blog-links";
import { PostCard } from "~/components/blog/post-card";
import { buttonVariants } from "~/components/ui/button-variants";
import { toBlogLocale } from "~/lib/blog/posts";
import type { BlogListItem } from "~/lib/blog/source";
import { cn } from "~/lib/utils";

import { PAD, PageSheet, SheetHead } from "./page-sheet";

/** The columns of the row, by the number of articles, so one or two articles fill the width instead of leaving empty cells. */
const COLUMNS: Record<number, string> = { 1: "min-[900px]:grid-cols-1", 2: "min-[900px]:grid-cols-2", 3: "min-[900px]:grid-cols-3" };

/** The newest blog articles in a row, read by the start page's loader. Nothing is shown while the blog has no article. */
export const BlogTeasers = ({ posts }: { posts: readonly BlogListItem[] }): ReactNode => {
    const { i18n } = useLingui();

    if (posts.length === 0) {
        return undefined;
    }

    return (
        <PageSheet aria-labelledby="blog-teasers-h" id="blog">
            <SheetHead
                id="blog-teasers-h"
                intro={<Trans>Artikel dazu, was ein Website-Check von außen beobachten kann und was nicht.</Trans>}
                tag={<Trans>Blog</Trans>}
                title={<Trans>Neu im Blog.</Trans>}
            />
            <div className={cn("grid border-t", COLUMNS[posts.length] ?? COLUMNS[3])}>
                {posts.map((post) => (
                    <PostCard key={post.slug} post={post} variant="teaser" />
                ))}
            </div>
            <div className={cn(PAD, "border-t py-8 text-center")}>
                <BlogIndexLink className={buttonVariants({ variant: "outline" })} locale={toBlogLocale(i18n.locale)}>
                    <Trans>Alle Artikel</Trans>
                </BlogIndexLink>
            </div>
        </PageSheet>
    );
};
