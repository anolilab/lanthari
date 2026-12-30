import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { IndexCard, STRETCH } from "~/components/blog/post-card";
import { CheckForm } from "~/components/landing/check-form";
import { CheckHead } from "~/components/landing/check-head";
import { PageSheet } from "~/components/landing/page-sheet";
import { ReportExcerpt } from "~/components/landing/report-excerpt";
import { RULE_COUNTS } from "~/content/rule-counts";
import type { BlogLocale } from "~/lib/blog/posts";
import { countLine } from "~/lib/intl/messages";
import { groupsCount } from "~/lib/rule-counts";
import { cn } from "~/lib/utils";

import { freeCheckLimits, REACH } from "./shared";
import { TOPIC_ICONS, TopicPageLink } from "./topic-links";
import { TOPIC_LIST } from "./topics";

export const TOPICS_TITLE = msg`Alle Themen`;
export const TOPICS_HEAD_TITLE = msg`Website-Prüfungen nach Thema`;
export const TOPICS_INTRO = msg`Eine kostenlose Prüfung, ein Bericht, mehrere Themen: Wähle ein Thema und lies, was Lanthari dazu beobachtet und was nicht.`;

/** The index of the section: an H1, the check form, and one card per topic with the number of rules of its group. */
export const TopicIndex = ({ groups = RULE_COUNTS.groups, locale }: { groups?: NonNullable<Parameters<typeof groupsCount>[1]>; locale: BlogLocale }): ReactNode => {
    const { i18n } = useLingui();

    return (
        <>
            <CheckHead aside={<ReportExcerpt />} id="topics-h" intro={i18n._(TOPICS_INTRO)} tag={<Trans>Themen</Trans>} title={i18n._(TOPICS_TITLE)}>
                <div className="grid w-full gap-3">
                    <CheckForm embedded />
                    <div className="text-caption text-muted-foreground grid max-w-xl gap-1.5">
                        <p>{freeCheckLimits(i18n)}</p>
                        <p>
                            {i18n._(msg`Die Zahlen sind die Größe des Regelwerks.`)} {i18n._(REACH)}
                        </p>
                    </div>
                </div>
            </CheckHead>
            <PageSheet>
                <ul>
                    {TOPIC_LIST.map((topic) => {
                        const Icon = TOPIC_ICONS[topic.id];
                        const line = countLine(i18n, groupsCount(topic.groups, groups));

                        return (
                            <IndexCard key={topic.id}>
                                <h2 className="font-title flex items-start gap-3 text-[1.1875rem] leading-snug font-semibold break-words">
                                    <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                                    <TopicPageLink className={cn("underline-offset-[0.2em] group-hover/post:underline", STRETCH)} id={topic.id} locale={locale}>
                                        {i18n._(topic.navTitle)}
                                    </TopicPageLink>
                                </h2>
                                <div className="grid gap-2">
                                    <p className="text-muted-foreground max-w-2xl">{i18n._(topic.navText)}</p>
                                    <p className="text-body-sm font-semibold">{i18n._(msg`Im Regelwerk: ${line}`)}</p>
                                </div>
                            </IndexCard>
                        );
                    })}
                </ul>
            </PageSheet>
        </>
    );
};
