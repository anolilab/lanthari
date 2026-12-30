import { Trans } from "@lingui/react/macro";
import { ArrowLeftIcon } from "lucide-react";
import type { ReactNode } from "react";

import { formatPostDate } from "~/components/blog/post-meta";
import { HEADLINE, PAD, PageSheet, SheetTag } from "~/components/landing/page-sheet";
import type { ComparisonSummary } from "~/lib/comparison/entries";
import { cn } from "~/lib/utils";

import { ComparisonIndexLink } from "./comparison-links";

/** One comparison: title, the date the facts about the tool were read, the body (`children`, the compiled MDX) and the sources. */
export const ComparisonPage = ({ children, page }: { children: ReactNode; page: ComparisonSummary }): ReactNode => {
    const checked = formatPostDate(page.checked, page.lang);

    return (
        <PageSheet aria-labelledby="comparison-h" className={cn(PAD, "grid gap-10 py-12 min-[900px]:py-14")}>
            <header className="grid min-w-0 grid-cols-[minmax(0,1fr)] justify-items-start gap-6">
                <ComparisonIndexLink
                    className="text-label inline-flex min-h-9 items-center gap-2 font-semibold underline-offset-[0.2em] hover:underline"
                    locale={page.lang}
                >
                    <ArrowLeftIcon aria-hidden="true" className="size-4" />
                    <Trans>Alle Vergleiche</Trans>
                </ComparisonIndexLink>
                {page.tags.length === 0 ? undefined : (
                    <ul className="flex flex-wrap gap-2">
                        {page.tags.map((tag) => (
                            <li key={tag}>
                                <SheetTag>{tag}</SheetTag>
                            </li>
                        ))}
                    </ul>
                )}
                <h1 className={cn(HEADLINE, "max-w-full break-words")} id="comparison-h" lang={page.lang}>
                    {page.title}
                </h1>
                <p className="text-muted-foreground text-lg" lang={page.lang}>
                    {page.description}
                </p>
                <p className="text-caption text-muted-foreground">
                    <Trans>
                        Stand der Angaben zu {page.tool}: <time dateTime={page.checked}>{checked}</time>
                    </Trans>
                </p>
            </header>
            <div className="min-w-0 border-t pt-8 [&>:first-child]:mt-0" lang={page.lang}>
                {children}
            </div>
            <aside aria-labelledby="comparison-sources-h" className="border-t pt-8">
                <h2 className="text-label text-muted-foreground font-semibold" id="comparison-sources-h">
                    <Trans>
                        Quellen, geprüft am <time dateTime={page.checked}>{checked}</time>
                    </Trans>
                </h2>
                <ul className="text-body-sm marker:text-dim mt-4 list-disc space-y-2 ps-6">
                    {page.sources.map((source) => (
                        <li key={source.url} lang={page.lang}>
                            <a className="text-link underline underline-offset-[0.2em]" href={source.url} rel="noreferrer noopener">
                                {source.label}
                            </a>
                        </li>
                    ))}
                </ul>
            </aside>
        </PageSheet>
    );
};
