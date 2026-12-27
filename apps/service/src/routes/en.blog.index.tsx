import { createFileRoute } from "@tanstack/react-router";

import { blogIndexHead } from "~/components/blog/blog-head";
import { BlogIndexRoute, loadBlogIndex } from "~/components/blog/blog-route";

export const Route = createFileRoute("/en/blog/")({
    loader: async ({ context }) => loadBlogIndex(context.i18n, "en"),
    head: ({ match }) => blogIndexHead({ i18n: match.context.i18n, locale: "en" }),
    component: EnglishBlog,
});

function EnglishBlog() {
    const { posts } = Route.useLoaderData();

    return <BlogIndexRoute posts={posts} />;
}
