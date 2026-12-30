import { createFileRoute } from "@tanstack/react-router";

import { blogPostHead } from "~/components/blog/blog-head";
import { BlogPostRoute, loadBlogPost } from "~/components/blog/blog-route";

export const Route = createFileRoute("/blog/$slug")({
    loader: async ({ context, params }) => loadBlogPost(context.i18n, "de", params.slug),
    head: ({ loaderData }) => blogPostHead(loaderData),
    component: GermanArticle,
});

function GermanArticle() {
    const { post } = Route.useLoaderData();

    return <BlogPostRoute post={post} />;
}
