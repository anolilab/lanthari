import type { I18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowRightIcon } from "lucide-react";
import type { ReactNode } from "react";

import { PageLink } from "~/components/pages/page-link";
import { Lantern } from "~/components/app/marks";
import { BlogPostLink } from "~/components/blog/blog-links";
import { CheckForm } from "~/components/landing/check-form";
import { CheckHead } from "~/components/landing/check-head";
import { FaqSheet } from "~/components/landing/faq";
import { PAD, PageSheet, Photo, Tick, Ticks, Win, WinBar } from "~/components/landing/page-sheet";
import { SignUpLink } from "~/components/landing/sign-up-link";
import { PAID_PLANS_LATER_PUBLIC } from "~/components/paid-plans-text";
import { buttonVariants } from "~/components/ui/button-variants";
import { RULE_COUNTS } from "~/content/rule-counts";
import { usePaidPlansOnSale } from "~/hooks/use-paid-plans";
import type { BlogLocale } from "~/lib/blog/posts";
import { countLine } from "~/lib/intl/messages";
import type { ReportGroup } from "~/lib/rule-counts";
import { groupsCount } from "~/lib/rule-counts";
import { cn } from "~/lib/utils";

import { freeCheckLimits, REACH } from "./shared";
import { TopicIndexLink, TopicPageLink, TOPIC_ICONS } from "./topic-links";
import { DEFAULT_CONTEXT, TOPICS } from "./topics";
import type { Topic, TopicContext, TopicRule } from "./types";

type Groups = NonNullable<Parameters<typeof groupsCount>[1]>;

export interface TopicPost {
    slug: string;
    title: string;
}

const H2 = "font-display text-[clamp(1.5rem,1.1rem+1.4vw,2rem)] leading-[1.1] font-medium tracking-[-0.03em] text-balance";

export const topicCountLine = (i18n: I18n, names: readonly ReportGroup[], groups: Groups = RULE_COUNTS.groups): string => {
    const line = countLine(i18n, groupsCount(names, groups));

    return `${i18n._(msg`Das Regelwerk hat zu diesem Thema ${line}.`)} ${i18n._(REACH)}`;
};

const basisLine = (i18n: I18n, rule: TopicRule, locale: BlogLocale): string | undefined => {
    const references = (locale === "en" ? rule.basisEn : rule.basis).join("; ");

    return rule.basis.length === 0 ? undefined : i18n._(msg`Grundlage: ${references}`);
};

/** How many rules the head's window names; the section below lists all of them with their basis. */
const WINDOW_RULES = 4;

/** The head's colour field: a window with the first rules of the group by their registry titles, so a visitor sees what the check names before typing an address. */
const RulesWindow = ({ groups, locale, topic }: { groups: Groups; locale: BlogLocale; topic: Topic }): ReactNode => {
    const { i18n, t } = useLingui();
    const line = countLine(i18n, groupsCount(topic.groups, groups));

    return (
        <Photo className="grid content-center px-4 py-8 min-[900px]:px-10 min-[900px]:py-12" tone="top">
            <Win className="text-start">
                <figcaption>
                    <WinBar>
                        <Lantern />
                        <strong className="font-semibold">
                            <Trans>Aus dem Regelwerk</Trans>
                        </strong>
                    </WinBar>
                </figcaption>
                <div className="grid gap-4 p-5">
                    <Ticks>
                        {topic.rules.slice(0, WINDOW_RULES).map((rule) => (
                            <Tick key={rule.id}>{locale === "en" ? rule.en : rule.de}</Tick>
                        ))}
                    </Ticks>
                    <p className="text-caption text-muted-foreground">{t`Im Regelwerk: ${line}`}</p>
                </div>
            </Win>
        </Photo>
    );
};

/** One block of a topic page: the heading on the left, the content on the right (stacked on a phone). */
const Section = ({ children, id, title }: { children: ReactNode; id: string; title: ReactNode }): ReactNode => (
    <PageSheet aria-labelledby={id}>
        <div className={cn(PAD, "grid gap-8 py-12 min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] min-[900px]:gap-16 min-[900px]:py-14")}>
            <h2 className={H2} id={id}>
                {title}
            </h2>
            <div className="grid min-w-0 content-start gap-5">{children}</div>
        </div>
    </PageSheet>
);

/** A list whose entries are separated by hairlines, for statements that are not ticks (what the check does not do). */
const Lines = ({ items }: { items: readonly string[] }): ReactNode => (
    <ul className="text-body-sm text-muted-foreground divide-y border-y">
        {items.map((item) => (
            <li className="py-3" key={item}>
                {item}
            </li>
        ))}
    </ul>
);

/**
 * A free topic page: what the check looks at in one subject, what the report shows, what the check does not do, questions, the other topics and the
 * way to an account, around the same check form as the start page. Every number is read from the generated counts (`groups`, `context`), never typed.
 * It renders the sheets only; the route puts them into the public frame.
 */
export const TopicPage = ({
    context = DEFAULT_CONTEXT,
    groups = RULE_COUNTS.groups,
    locale,
    posts,
    topic,
}: {
    context?: TopicContext;
    groups?: Groups;
    locale: BlogLocale;
    posts: readonly TopicPost[];
    topic: Topic;
}): ReactNode => {
    const { i18n } = useLingui();
    const paidPlansOnSale = usePaidPlansOnSale();
    const facts = topic.facts(context);
    const faq = topic.faq(context);
    const related = topic.related.map((id) => TOPICS[id]);

    return (
        <>
            <CheckHead
                aside={<RulesWindow groups={groups} locale={locale} topic={topic} />}
                dim={i18n._(topic.dim)}
                id="topic-h"
                intro={i18n._(topic.intro)}
                tag={<Trans>Prüfung</Trans>}
                title={i18n._(topic.title)}
            >
                <div className="grid w-full gap-3">
                    <CheckForm embedded label={i18n._(topic.formLabel)} />
                    <div className="text-caption text-muted-foreground grid max-w-xl gap-1.5">
                        <p>{freeCheckLimits(i18n)}</p>
                        <p>
                            <Trans>Das Formular startet die ganze Prüfung, nicht nur dieses Thema. Der Bericht enthält auch die anderen Themen.</Trans>
                        </p>
                    </div>
                </div>
            </CheckHead>

            <Section id="looks-at-h" title={<Trans>Was die Prüfung ansieht</Trans>}>
                <p className="font-semibold">{topicCountLine(i18n, topic.groups, groups)}</p>
                <Ticks>
                    {topic.looksAt.map((item) => (
                        <Tick key={item.id}>{i18n._(item)}</Tick>
                    ))}
                </Ticks>
                {facts.map((fact) => (
                    <p className="text-body-sm text-muted-foreground" key={fact.id}>
                        {i18n._(fact)}
                    </p>
                ))}
                <h3 className="font-title text-title mt-4 font-semibold">
                    <Trans>Beispiele aus dem Regelwerk</Trans>
                </h3>
                <ul className="divide-y border-y">
                    {topic.rules.map((rule) => {
                        const basis = basisLine(i18n, rule, locale);

                        return (
                            <li className="grid gap-1 py-3" key={rule.id}>
                                <span className="font-semibold">{locale === "en" ? rule.en : rule.de}</span>
                                {basis === undefined ? undefined : <span className="text-caption text-muted-foreground">{basis}</span>}
                            </li>
                        );
                    })}
                </ul>
            </Section>

            <Section id="report-h" title={<Trans>Was der Bericht zeigt</Trans>}>
                <Ticks>
                    {topic.reportShows.map((item) => (
                        <Tick key={item.id}>{i18n._(item)}</Tick>
                    ))}
                </Ticks>
                <p className="text-body-sm text-muted-foreground">
                    <Trans>
                        Wie das aussieht, zeigt der{" "}
                        <PageLink className="text-foreground underline decoration-[max(1px,0.08em)] underline-offset-[0.2em]" page="example-report">
                            Beispielbericht
                        </PageLink>
                        . Die Daten darin sind erfunden.
                    </Trans>
                </p>
            </Section>

            <Section id="not-h" title={<Trans>Was die Prüfung nicht leistet</Trans>}>
                <Lines
                    items={[
                        ...topic.notDone.map((item) => i18n._(item)),
                        ...(topic.namesPaidPlan === true && !paidPlansOnSale ? [i18n._(PAID_PLANS_LATER_PUBLIC)] : []),
                        i18n._(msg`Sie bewertet nichts rechtlich. Der Bericht beschreibt, was beobachtet wurde, und nennt die Grundlage der Regel. Ob daraus im Einzelfall ein Problem folgt, beurteilt eine Fachperson.`),
                        i18n._(msg`Ein Bericht ohne Meldungen bedeutet nur, dass die Regeln auf den gelesenen Seiten nichts beobachtet haben.`),
                    ]}
                />
            </Section>

            <FaqSheet items={faq} />

            <Section id="more-h" title={<Trans>Weitere Themen</Trans>}>
                <ul className="divide-y border-y">
                    {related.map((other) => {
                        const Icon = TOPIC_ICONS[other.id];

                        return (
                            <li key={other.id}>
                                <TopicPageLink className="grid grid-cols-[1.25rem_1fr] items-start gap-3 py-4 [@media(hover:hover)]:hover:bg-background" id={other.id} locale={locale}>
                                    <Icon aria-hidden="true" className="mt-0.5 size-5" />
                                    <span>
                                        <span className="text-body-md block font-semibold underline-offset-[0.2em]">{i18n._(other.navTitle)}</span>
                                        <span className="text-body-sm text-muted-foreground block">{i18n._(other.navText)}</span>
                                    </span>
                                </TopicPageLink>
                            </li>
                        );
                    })}
                </ul>
                <TopicIndexLink className="text-label inline-flex min-h-9 items-center gap-2 font-semibold underline-offset-[0.2em] hover:underline pointer-coarse:min-h-11" locale={locale}>
                    <Trans>Alle Themen</Trans>
                    <ArrowRightIcon aria-hidden="true" className="size-4" />
                </TopicIndexLink>
                {posts.length === 0 ? undefined : (
                    <>
                        <h3 className="font-title text-title mt-4 font-semibold">
                            <Trans>Dazu im Blog</Trans>
                        </h3>
                        <ul className="divide-y border-y">
                            {posts.map((post) => (
                                <li key={post.slug}>
                                    <BlogPostLink
                                        className="text-body-md block py-3 font-semibold underline-offset-[0.2em] hover:underline"
                                        locale={locale}
                                        slug={post.slug}
                                    >
                                        {post.title}
                                    </BlogPostLink>
                                </li>
                            ))}
                        </ul>
                    </>
                )}
            </Section>

            <PageSheet aria-labelledby="cta-h">
                <div className={cn(PAD, "grid justify-items-center gap-5 py-16 text-center min-[900px]:py-20")}>
                    <h2 className="font-display max-w-[18ch] text-[clamp(1.75rem,1.2rem+2.4vw,2.75rem)] leading-[1.08] font-medium tracking-[-0.035em] text-balance" id="cta-h">
                        <Trans>Regelmäßig prüfen lassen.</Trans>
                    </h2>
                    <p className="text-muted-foreground max-w-lg">
                        <Trans>
                            Mit einem kostenlosen Konto bestätigst du, dass die Website dir gehört. Danach prüft Lanthari regelmäßig und zeigt dir bei jedem Lauf, was neu ist und was
                            behoben wurde.
                        </Trans>
                    </p>
                    <SignUpLink className={buttonVariants()}>
                        <Trans>Konto anlegen</Trans>
                    </SignUpLink>
                </div>
            </PageSheet>
        </>
    );
};
