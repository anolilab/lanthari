import type { ReactNode } from "react";

import { BlogTeasers } from "~/components/landing/blog-teasers";
import { Channels } from "~/components/landing/channels";
import { WhatIsChecked } from "~/components/landing/checked";
import { ClosingCall } from "~/components/landing/closing";
import { Faq } from "~/components/landing/faq";
import { Features } from "~/components/landing/features";
import { Hero } from "~/components/landing/hero";
import { Plans } from "~/components/landing/pricing";
import { PublicFrame } from "~/components/landing/public-frame";
import { Principles } from "~/components/landing/principle";
import { RuleNews } from "~/components/landing/rule-news";
import type { BlogListItem } from "~/lib/blog/source";

/** The public landing page: the free check up front, then what is checked, what the product does, for whom and at what price. */
export function LandingPage({ posts }: { posts: readonly BlogListItem[] }): ReactNode {
    return (
        <PublicFrame>
            <Hero />
            <WhatIsChecked />
            <Features />
            <Channels />
            <Principles />
            <Plans />
            <Faq />
            <RuleNews />
            <BlogTeasers posts={posts} />
            <ClosingCall />
        </PublicFrame>
    );
}
