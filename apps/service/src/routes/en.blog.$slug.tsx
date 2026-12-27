import { createFileRoute } from "@tanstack/react-router";

import { blogPostHead } from "~/components/blog/blog-head";
import { BlogPostRoute, loadBlogPost } from "~/components/blog/blog-route";

export const Route = createFileRoute("/en/blog/$slug")({
    loader: async ({ context, params }) => loadBlogPost(context.i18n, "en", params.slug),
    head: ({ loaderData }) => blogPostHead(loaderData),
    component: EnglishArticle,
});

function EnglishArticle() {
    const { post } = Route.useLoaderData();

    return <BlogPostRoute post={post} />;
}
