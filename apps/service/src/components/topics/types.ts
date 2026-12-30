import type { MessageDescriptor } from "@lingui/core";

import type { ReportGroup } from "~/lib/rule-counts";
import type { TopicId } from "~/lib/topics/entries";

/** The WCAG numbers a page may state: the shape of `WCAG_COVERAGE`, so a test can hand in other ones. */
export interface Coverage {
    automated: number;
    baselineAutomated: number;
    baselineTotal: number;
    total: number;
}

/** What a topic's own numbers are read from. The page passes the generated constants; a test passes others. */
export interface TopicContext {
    coverage: Coverage;
}

/**
 * A rule of the registry as a topic page names it: the id, its title in both languages and the references it rests on, copied from the registry.
 * Titles come in both languages from the registry itself, not from the message catalog, so a rename there is one test failure here
 * (`tests/unit/topic-rules.test.ts` compares every field with the engine's registries).
 */
export interface TopicRule {
    /** References of the rule's basis as the registry writes them, the ones worth showing. May be empty. */
    basis: readonly string[];
    /** The same references as the English report prints them (`referenceEn`, or the locator words in English), one for each entry of `basis`. */
    basisEn: readonly string[];
    de: string;
    en: string;
    id: string;
}

export interface TopicFaq {
    answer: readonly MessageDescriptor[];
    question: MessageDescriptor;
}

export interface Topic {
    /** What the topic says of the numbers it needs (WCAG coverage, pages read), as paragraphs in the section "what the check looks at". */
    facts: (context: TopicContext) => readonly MessageDescriptor[];
    faq: (context: TopicContext) => readonly TopicFaq[];
    /** The button of the check form. */
    formLabel: MessageDescriptor;
    headDescription: MessageDescriptor;
    /** The title of the page in a search result; `linkTitle` is the shorter one the site itself links it with. */
    headTitle: MessageDescriptor;
    /** The title's second, grey part. */
    dim: MessageDescriptor;
    /** The groups of the generated counts this topic stands for. Usually a card of the start page (`CARD_GROUPS`); a card that two topics share is split between them. */
    groups: readonly ReportGroup[];
    id: TopicId;
    intro: MessageDescriptor;
    /** The text of a link to the page on the start page and in the footer. */
    linkTitle: MessageDescriptor;
    /** What the check looks at in this subject, one paragraph each. */
    looksAt: readonly MessageDescriptor[];
    navText: MessageDescriptor;
    navTitle: MessageDescriptor;
    /** Whether `notDone` names a paid plan, so the page adds that none can be bought while that is so. */
    namesPaidPlan?: true;
    /** What the check does not do in this subject, besides what every page says. */
    notDone: readonly MessageDescriptor[];
    /** Slugs of blog articles that belong to the topic. A slug without an article is left out of the page. */
    posts: readonly string[];
    /** Topics that sit next to this one. */
    related: readonly TopicId[];
    reportShows: readonly MessageDescriptor[];
    /** Real rules of the group, named by their registry titles. */
    rules: readonly TopicRule[];
    title: MessageDescriptor;
}
