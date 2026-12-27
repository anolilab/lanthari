import { createFileRoute } from "@tanstack/react-router";

import { blogIndexHead } from "~/components/blog/blog-head";
import { BlogIndexRoute, loadBlogIndex } from "~/components/blog/blog-route";

export const Route = createFileRoute("/blog/")({
    loader: async ({ context }) => loadBlogIndex(context.i18n, "de"),
    head: ({ match }) => blogIndexHead({ i18n: match.context.i18n, locale: "de" }),
    component: GermanBlog,
});

function GermanBlog() {
    const { posts } = Route.useLoaderData();

    return <BlogIndexRoute posts={posts} />;
}
