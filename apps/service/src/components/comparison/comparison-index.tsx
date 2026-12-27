import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { IndexCard, STRETCH } from "~/components/blog/post-card";
import { PAD, PageSheet, SheetHead } from "~/components/landing/page-sheet";
import type { BlogLocale } from "~/lib/blog/posts";
import type { ComparisonGroup, ComparisonSummary } from "~/lib/comparison/entries";
import { firstSentence, groupComparisons } from "~/lib/comparison/entries";
import { cn } from "~/lib/utils";

import { ComparisonPageLink } from "./comparison-links";

export const COMPARISONS_TITLE = msg`Alle Vergleiche`;
export const COMPARISONS_INTRO = msg`Wie sich Lanthari von anderen Werkzeugen unterscheidet, Punkt für Punkt und mit Quellen, die mit Datum genannt sind.`;

const GROUP_TITLES: Record<ComparisonGroup, MessageDescriptor> = {
    banner: msg`Cookie-Banner-Plattformen`,
    scanner: msg`Website-Check- und Barrierefreiheits-Scanner`,
};

/** The index of the section: an H1, one sentence, and the comparisons under the heading of their group, each a card that is one link. */
export const ComparisonIndex = ({ entries, locale }: { entries: readonly ComparisonSummary[]; locale: BlogLocale }): ReactNode => {
    const { i18n } = useLingui();
    const sections = groupComparisons(entries);

    return (
        <PageSheet aria-labelledby="comparisons-h">
            <SheetHead as="h1" id="comparisons-h" intro={i18n._(COMPARISONS_INTRO)} tag={<Trans>Vergleiche</Trans>} title={i18n._(COMPARISONS_TITLE)} />
            {sections.length === 0 ? (
                <p className={cn(PAD, "text-muted-foreground border-t py-12")}>
                    <Trans>Noch keine Vergleiche.</Trans>
                </p>
            ) : (
                sections.map(({ entries: group, group: key }) => (
                    <section aria-labelledby={`comparisons-${key}-h`} className="border-t" key={key}>
                        <h2
                            className={cn(PAD, "font-display pt-10 text-[clamp(1.25rem,1rem+0.8vw,1.5rem)] leading-[1.15] font-medium tracking-[-0.02em]")}
                            id={`comparisons-${key}-h`}
                        >
                            {i18n._(GROUP_TITLES[key])}
                        </h2>
                        <ul className="mt-6">
                            {group.map((entry) => (
                                <IndexCard key={entry.slug}>
                                    <h3 className="font-title text-[1.1875rem] leading-snug font-semibold break-words" lang={entry.lang}>
                                        <ComparisonPageLink
                                            className={cn("underline-offset-[0.2em] group-hover/post:underline", STRETCH)}
                                            locale={locale}
                                            slug={entry.slug}
                                        >
                                            {entry.tool}
                                        </ComparisonPageLink>
                                    </h3>
                                    <p className="text-body-sm text-muted-foreground max-w-2xl" lang={entry.lang}>
                                        {firstSentence(entry.description)}
                                    </p>
                                </IndexCard>
                            ))}
                        </ul>
                    </section>
                ))
            )}
        </PageSheet>
    );
};
