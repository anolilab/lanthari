/**
 * The files of a content collection (`content/blog`, `content/vergleich`) are named `<slug>.mdx` for German and `<slug>.en.mdx` for English.
 * Nothing here imports the generated collections, so a test can run it; the `source.ts` of each section hands it the documents.
 */

import type { BlogLocale } from "~/lib/blog/posts";

const FILE_NAME = /^(?<slug>.+?)(?:\.(?<lang>en))?\.mdx?$/u;

/** `was-ein-check.mdx` is German, `was-ein-check.en.mdx` its English version; both answer to the slug `was-ein-check`. */
export const parseContentPath = (path: string): { lang: BlogLocale; slug: string } | undefined => {
    const groups = FILE_NAME.exec(path)?.groups;

    if (groups?.["slug"] === undefined) {
        return undefined;
    }

    return { lang: groups["lang"] === "en" ? "en" : "de", slug: groups["slug"] };
};

/** The documents of a collection that are named like a page, each turned into an entry by `map` with the language and slug its file name says. */
export const mdxEntries = <Doc extends { info: { path: string } }, Entry>(docs: readonly Doc[], map: (doc: Doc, file: { lang: BlogLocale; slug: string }) => Entry): Entry[] =>
    docs.flatMap((doc) => {
        const file = parseContentPath(doc.info.path);

        return file === undefined ? [] : [map(doc, file)];
    });
