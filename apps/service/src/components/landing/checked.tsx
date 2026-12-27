import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { SeverityMark } from "~/components/app/marks";
import { TopicPageLink } from "~/components/topics/topic-links";
import { TOPICS } from "~/components/topics/topics";
import { useTopicPagesLinked } from "~/hooks/use-topic-pages-linked";
import { toBlogLocale } from "~/lib/blog/posts";
import type { TopicId } from "~/lib/topics/entries";
import { countLine, ruleCount, rulesCountedNote, wcagCoverageNote, wcagCoverageText } from "~/lib/intl/messages";
import { LAW_NAME } from "~/lib/law-names";
import { cardCount, COVERAGE, lawList, TOTAL_RULES } from "~/lib/rule-counts";
import { cn } from "~/lib/utils";

import { CHECK_GROUPS } from "./check-groups";
import { Code } from "./code";
import { PAD, PageSheet, SheetHead } from "./page-sheet";
import { SEVERITY_WORD } from "~/lib/severity-word";

/** What each group adds to its name and icon (`CHECK_GROUPS`): the text, one example of what a report says and how severe it is. The first two are the ones most sites get findings in, so they take the wide tiles. The examples are invented, like every example on this page (the footer says so). */
const DETAILS: Record<(typeof CHECK_GROUPS)[number]["id"], { body: MessageDescriptor; example: ReactNode; level: keyof typeof SEVERITY_WORD; wide?: boolean }> =
    {
        consent: {
            body: msg`Was der Cookie-Banner tut, bevor und nachdem jemand wählt: welche Anfragen hinausgehen und ob »Ablehnen« gleich erreichbar ist.`,
            example: <Trans>»Ablehnen« ist erst auf der zweiten Ebene des Banners erreichbar, »Alle akzeptieren« auf der ersten.</Trans>,
            level: "hoch",
            wide: true,
        },
        doc: {
            body: msg`Ob Impressum und Datenschutzerklärung erreichbar sind und zu den Diensten passen, die die Website wirklich lädt.`,
            example: (
                <Trans>
                    Die Seite lädt Schriften von <Code>fonts.googleapis.com</Code>, ohne dass die Datenschutzerklärung den Dienst nennt.
                </Trans>
            ),
            level: "mittel",
            wide: true,
        },
        access: {
            body: msg`Textalternativen, Kontraste und Beschriftungen, soweit sich das automatisch beobachten lässt.`,
            example: (
                <Trans>
                    Drei Bilder auf <Code>/produkte</Code> haben keine Textalternative.
                </Trans>
            ),
            level: "mittel",
        },
        shop: {
            body: msg`Die Beschriftung des Bestell-Buttons und weitere Pflichtangaben im Bestellablauf.`,
            example: <Trans>Der Bestell-Button heißt »Weiter« statt »zahlungspflichtig bestellen«.</Trans>,
            level: "hoch",
        },
        search: {
            body: msg`Sitemap, Fehlerseiten und weitere technische Grundlagen, die Auffindbarkeit und Tempo betreffen.`,
            example: <Trans>Die Sitemap nennt vier Adressen, die mit 404 antworten.</Trans>,
            level: "niedrig",
        },
    };

/** The topic pages that go deeper into each group of the report. The search and technical group has two. */
const TOPICS_OF: Record<(typeof CHECK_GROUPS)[number]["id"], readonly TopicId[]> = {
    access: ["accessibility"],
    consent: ["cookie-banner"],
    doc: ["legal-pages"],
    search: ["search", "technical"],
    shop: ["shop"],
};

const CHECKED = CHECK_GROUPS.map((group) => ({ ...group, ...DETAILS[group.id] }));

export const WhatIsChecked = (): ReactNode => {
    const { i18n } = useLingui();
    // The topic pages are linked only while they are indexed (`TOPIC_PAGES_INDEXED`).
    const topicLinks = useTopicPagesLinked();

    return (
        <PageSheet aria-labelledby="checked-h" id="checked">
            <SheetHead
                id="checked-h"
                intro={
                    <Trans>
                        Lanthari prüft, was sich von außen an deiner Website beobachten lässt. Eine rechtliche Bewertung im Einzelfall gehört nicht dazu.
                    </Trans>
                }
                tag={<Trans>Geprüft</Trans>}
                title={<Trans>Was Lanthari prüft.</Trans>}
            />
            <ul className="bg-border grid gap-px border-y min-[720px]:grid-cols-2 min-[1024px]:grid-cols-6">
                {CHECKED.map((item) => (
                    <li
                        className={cn(
                            "bg-card grid scroll-mt-24 content-start gap-4 p-6 min-[720px]:row-span-4 min-[720px]:grid-rows-subgrid min-[900px]:p-8",
                            item.wide ? "min-[1024px]:col-span-3" : "min-[1024px]:col-span-2",
                            // Five tiles on two columns leave one alone: it takes the full row.
                            "min-[720px]:last:col-span-2 min-[1024px]:last:col-span-2",
                        )}
                        id={`group-${item.id}`}
                        key={item.id}
                    >
                        <div className="flex items-center gap-3">
                            <item.icon aria-hidden="true" className="size-5" />
                            <h3 className="font-title text-title font-semibold">{i18n._(item.title)}</h3>
                        </div>
                        <p className="text-muted-foreground max-w-xl">{i18n._(item.body)}</p>
                        <div className="grid gap-2">
                            <p className="text-body-sm font-semibold">{countLine(i18n, cardCount(item.id))}</p>
                            {topicLinks
                                ? TOPICS_OF[item.id].map((id) => (
                                      <TopicPageLink
                                          className="text-body-sm inline-flex w-fit items-center gap-2 font-medium underline decoration-[max(1px,0.08em)] underline-offset-[0.2em] pointer-coarse:min-h-11"
                                          id={id}
                                          key={id}
                                          locale={toBlogLocale(i18n.locale)}
                                      >
                                          {i18n._(TOPICS[id].linkTitle)}
                                      </TopicPageLink>
                                  ))
                                : undefined}
                        </div>
                        <div className="bg-background text-body-sm grid gap-1 border px-4 py-3">
                            <p className="inline-flex items-center gap-2">
                                <SeverityMark level={item.level} />
                                <span className="font-semibold">{i18n._(SEVERITY_WORD[item.level])}</span>
                                <span className="text-muted-foreground">
                                    <Trans>Beispiel</Trans>
                                </span>
                            </p>
                            <p className="break-words">{item.example}</p>
                        </div>
                    </li>
                ))}
            </ul>
            <div className={cn(PAD, "grid scroll-mt-24 gap-3 border-b py-10")} id="wcag-coverage">
                <h3 className="font-title text-title font-semibold">
                    <Trans>Barrierefreiheit: was automatisch geprüft wird</Trans>
                </h3>
                <p className="max-w-3xl">{wcagCoverageText(i18n, COVERAGE)}</p>
                <p className="text-muted-foreground text-caption max-w-3xl">{wcagCoverageNote(i18n)}</p>
            </div>
            <div className={cn(PAD, "grid scroll-mt-24 gap-3 py-10")} id="rules-per-law">
                <h3 className="font-title text-title font-semibold">
                    <Trans>Regeln je Gesetz</Trans>
                </h3>
                <ul className="text-body-sm flex flex-wrap gap-x-6 gap-y-1">
                    {lawList().map(({ count, law }) => (
                        <li key={law}>
                            <span className="font-semibold">{i18n._(LAW_NAME[law])}</span>
                            <span className="text-muted-foreground">: {ruleCount(i18n, count)}</span>
                        </li>
                    ))}
                </ul>
                <p className="text-muted-foreground text-caption max-w-3xl">{rulesCountedNote(i18n, TOTAL_RULES)}</p>
            </div>
        </PageSheet>
    );
};
