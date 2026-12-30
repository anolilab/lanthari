import type { I18n } from "@lingui/core";
import { notFound } from "@tanstack/react-router";
import { use } from "react";
import type { ReactNode } from "react";

import { comparisonMdxComponents } from "~/components/blog/mdx-map";
import { PublicFrame } from "~/components/landing/public-frame";
import { vergleich } from "~/lib/collections";
import { activateLocale } from "~/lib/intl/client";
import { fetchComparison, fetchComparisonList } from "~/functions/comparison";
import type { BlogLocale } from "~/lib/blog/posts";
import type { Comparison } from "~/lib/comparison/source";

import { ComparisonIndex } from "./comparison-index";
import { ComparisonPage } from "./comparison-page";

/** The compiled pages are loaded one by one; the route's loader preloads the one it needs, so the server render and the first paint have it. */
const pages = vergleich.client();

export const loadComparisonIndex = async (i18n: I18n, locale: BlogLocale): Promise<{ entries: Comparison[] }> => {
    await activateLocale(i18n, locale);

    return { entries: await fetchComparisonList({ data: locale }) };
};

export function ComparisonIndexRoute({ entries, locale }: { entries: readonly Comparison[]; locale: BlogLocale }): ReactNode {
    return (
        <PublicFrame>
            <ComparisonIndex entries={entries} locale={locale} />
        </PublicFrame>
    );
}

/** The loader of both page routes. A slug without a file in this language is a 404: the two languages are different addresses, with no fallback. */
export const loadComparison = async (i18n: I18n, locale: BlogLocale, slug: string): Promise<{ page: Comparison; twin: boolean }> => {
    await activateLocale(i18n, locale);

    const found = await fetchComparison({ data: { locale, slug } });

    if (found === null) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- TanStack Router's documented way to answer 404
        throw notFound();
    }

    await pages.get(found.page.path)?.preload();

    return found;
};

export function ComparisonPageRoute({ page }: { page: Comparison }): ReactNode {
    const compiled = pages.get(page.path);
    // Not `compiled.body`: that stops calling `use()` once loaded, which React reports as an error while hydrating.
    const Content = compiled && use(compiled.load()).body;

    return (
        <PublicFrame>
            <ComparisonPage page={page}>{Content === undefined ? null : <Content components={comparisonMdxComponents} />}</ComparisonPage>
        </PublicFrame>
    );
}
