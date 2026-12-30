import { Trans } from "@lingui/react/macro";
import { ArrowRightIcon } from "lucide-react";
import type { ReactNode } from "react";

import { BlogPostLink } from "~/components/blog/blog-links";
import { PostMeta } from "~/components/blog/post-meta";
import { PAD } from "~/components/landing/page-sheet";
import type { BlogListItem } from "~/lib/blog/source";
import { cn } from "~/lib/utils";

/** What the three places that list articles share: the whole card is the link, and the hover fills it. */
export const CARD = "group/post [@media(hover:hover)]:hover:bg-background relative grid";
export const STRETCH = "after:absolute after:inset-0";

/** One line of a ruled list (articles, comparisons, topics): a column for the label and one for the text, the whole line the link. */
export const IndexCard = ({ children }: { children: ReactNode }): ReactNode => (
    <li className={cn(PAD, CARD, "grid-cols-[minmax(0,1fr)] gap-3 border-t py-8 min-[900px]:grid-cols-[16rem_minmax(0,1fr)] min-[900px]:gap-10")}>{children}</li>
);

type Variant = "featured" | "row" | "teaser";

/**
 * An article in a list. `featured` is the newest one on the blog page, large; `row` is a line of the ruled list below it (a list item);
 * `teaser` is one of the short cards on the start page. The title is the link and stretches over the card.
 */
export const PostCard = ({ post, variant }: { post: BlogListItem; variant: Variant }): ReactNode => {
    const link = (className: string): ReactNode => (
        <BlogPostLink className={cn(className, STRETCH)} locale={post.lang} slug={post.slug}>
            {post.title}
        </BlogPostLink>
    );

    if (variant === "featured") {
        return (
            <article className={cn(PAD, CARD, "grid-cols-[minmax(0,1fr)] gap-5 border-t py-12 min-[900px]:py-14")}>
                <PostMeta minutes={post.minutes} published={post.published} />
                <h2
                    className="font-display max-w-3xl text-[clamp(1.75rem,1.2rem+2vw,2.25rem)] leading-[1.1] font-medium tracking-[-0.03em] text-balance break-words"
                    lang={post.lang}
                >
                    {link("")}
                </h2>
                <p className="text-muted-foreground max-w-2xl" lang={post.lang}>
                    {post.description}
                </p>
                <span
                    aria-hidden="true"
                    className="text-label inline-flex items-center gap-2 font-semibold underline-offset-[0.2em] group-hover/post:underline"
                >
                    <Trans>Artikel lesen</Trans>
                    <ArrowRightIcon className="size-4" />
                </span>
            </article>
        );
    }

    const title = (
        <h3 className="font-title text-[1.1875rem] leading-snug font-semibold break-words" lang={post.lang}>
            {link("underline-offset-[0.2em] group-hover/post:underline")}
        </h3>
    );

    if (variant === "row") {
        return (
            <IndexCard>
                <div>
                    <PostMeta minutes={post.minutes} published={post.published} />
                </div>
                <div className="grid max-w-2xl grid-cols-[minmax(0,1fr)] gap-2">
                    {title}
                    <p className="text-body-sm text-muted-foreground" lang={post.lang}>
                        {post.description}
                    </p>
                </div>
            </IndexCard>
        );
    }

    return (
        <article className={cn(PAD, CARD, "content-start gap-3 py-8 not-first:border-t min-[900px]:not-first:border-t-0 min-[900px]:not-first:border-l")}>
            <PostMeta minutes={post.minutes} published={post.published} />
            {title}
            <p className="text-body-sm text-muted-foreground line-clamp-4" lang={post.lang}>
                {post.description}
            </p>
        </article>
    );
};
