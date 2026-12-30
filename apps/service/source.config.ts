import { defineConfig } from "fumadocs-mdx/config";

export default defineConfig({
    // Articles are prose, tables and links: no code highlighting, no image sizing, no package-manager tabs, which also keeps them out of the worker bundle.
    mdxOptions: { rehypeCodeOptions: false, remarkImageOptions: false, remarkNpmOptions: false },
});
