/**
 * The public sections that have an address in each language (the blog, comparisons, topic pages, agent pages, the integrations page, the support page). The language of a request, the language
 * switch, the sitemap, the footer, the menus and `/llms.txt` read these entries, so a new section is one entry here, not an edit in each of them.
 * The topic and agent pages are behind a switch (`~/lib/site-flags`); `sectionLinked` is the one place that asks it.
 * Nothing here imports a component or a generated collection, so a test can run it. A link's element stays with the component that renders it, because
 * the router types `to` per route.
 */

import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";

import { agentMarkdownPath, agentPath, agentSitemapEntries, agentTwinPath, localeOfAgentPath } from "~/lib/agents/entries";
import { blogPath, blogTwinPath, localeOfBlogPath } from "~/lib/blog/entries";
import type { BlogLocale } from "~/lib/blog/posts";
import { comparisonPath, comparisonTwinPath, localeOfComparisonPath } from "~/lib/comparison/entries";
import { integrationsPath, integrationsTwinPath, localeOfIntegrationsPath } from "~/lib/integrations/entries";
import { legalTwinPath } from "~/lib/legal-copies";
import { flagOn } from "~/lib/site-flags";
import type { SectionFlags, SiteFlag, SiteFlags } from "~/lib/site-flags";
import { localeOfPagePath, pageTwinPath } from "~/lib/pages/entries";
import { localeOfSupportPath, supportPath, supportTwinPath } from "~/lib/support/entries";
import { localeOfTopicPath, topicPath, topicSitemapEntries, topicTwinPath } from "~/lib/topics/entries";

export interface SitemapEntry {
    lastmod?: string;
    path: string;
}

export interface SitemapContext {
    /** The articles each language lists (drafts left out), each with the day it last changed. */
    articles: Record<BlogLocale, ReadonlyArray<{ lastmod: string; slug: string }>>;
    /** The comparisons each language lists (drafts left out), each with the day it last changed. */
    comparisons: Record<BlogLocale, ReadonlyArray<{ lastmod: string; slug: string }>>;
    flags: SiteFlags;
}

export interface PublicSection {
    /** The switch the section is behind, or `undefined` for a section that always exists. */
    flag?: SiteFlag;
    /** What the section's index is called wherever it is linked (the footer, the menus). */
    label: MessageDescriptor;
    /** The lines `/llms.txt` lists the section's pages with (Markdown list items), empty for a section it does not list. */
    llms: () => string[];
    /** The language a path of the section forces, or `undefined` for any other path. */
    localeOfPath: (pathname: string) => BlogLocale | undefined;
    /** The address of the section's index in `locale`. */
    path: (locale: BlogLocale) => string;
    /** What the sitemap lists of the section while it is linked, in the order it lists them. */
    sitemap: (context: SitemapContext) => SitemapEntry[];
    /** The same page in the other language, or `undefined` outside the section. */
    twinPath: (pathname: string, locale: BlogLocale) => string | undefined;
}

export const BLOG_SECTION: PublicSection = {
    label: msg`Blog`,
    // `/llms.txt` lists the articles themselves, which only the route can read.
    llms: () => [],
    localeOfPath: localeOfBlogPath,
    path: blogPath,
    sitemap: ({ articles }) =>
        (["de", "en"] as const).flatMap((locale) => [{ path: blogPath(locale) }, ...articles[locale].map(({ lastmod, slug }) => ({ lastmod, path: blogPath(locale, slug) }))]),
    twinPath: blogTwinPath,
};

export const COMPARISON_SECTION: PublicSection = {
    label: msg`Vergleiche`,
    // Not in `/llms.txt`.
    llms: () => [],
    localeOfPath: localeOfComparisonPath,
    path: comparisonPath,
    // Each language of a comparison is its own address. The index is listed once the section has a page, so a build with only drafts lists nothing.
    sitemap: ({ comparisons }) =>
        (["de", "en"] as const).flatMap((locale) =>
            comparisons[locale].length === 0
                ? []
                : [{ path: comparisonPath(locale) }, ...comparisons[locale].map(({ lastmod, slug }) => ({ lastmod, path: comparisonPath(locale, slug) }))],
        ),
    twinPath: comparisonTwinPath,
};

export const TOPIC_SECTION: PublicSection = {
    flag: "topics",
    label: msg`Alle Themen`,
    llms: () => [
        `- [Prüfungen nach Thema](${topicPath("de")}): Was die Prüfung bei Barrierefreiheit, Cookie-Banner, rechtlichen Seiten, Shop-Pflichten, Suche und Technik ansieht.`,
        `- [Barrierefreiheit prüfen](${topicPath("de", "accessibility")}): Was ein Browser-Test an einer Seite automatisch beobachtet und was von Hand zu prüfen bleibt.`,
        `- [Cookie-Banner prüfen](${topicPath("de", "cookie-banner")}): Was die Website lädt und speichert, bevor und nachdem jemand im Banner wählt.`,
        `- [Impressum und Datenschutzerklärung prüfen](${topicPath("de", "legal-pages")}): Ob beide Seiten erreichbar sind und welche geladenen Dienste die Erklärung nennt.`,
        `- [Shop-Pflichten prüfen](${topicPath("de", "shop")}): Widerruf, Preisangaben, Versand und Lieferzeit in einem Shop.`,
        `- [Auffindbarkeit in der Suche prüfen](${topicPath("de", "search")}): Titel, Sitemap, Sprachangaben und strukturierte Daten.`,
        `- [Technische Grundlagen prüfen](${topicPath("de", "technical")}): Verbindung, Sicherheits-Header, E-Mail-Einträge und Ladezeit.`,
        `- [Website checks by topic](${topicPath("en")}): The same pages in English.`,
    ],
    localeOfPath: localeOfTopicPath,
    path: topicPath,
    sitemap: () => topicSitemapEntries(true),
    twinPath: topicTwinPath,
};

export const AGENT_SECTION: PublicSection = {
    flag: "agents",
    label: msg`KI-Agenten`,
    llms: () => [
        `- [KI-Agenten und MCP-Server als Text](${agentMarkdownPath("de")}): Verbinden, Werkzeuge, Rechte, Regeln und Grenzen, als Markdown.`,
        `- [KI-Agenten und MCP-Server](${agentPath("de")}): Dieselbe Seite als HTML.`,
        `- [AI agents and the MCP server as text](${agentMarkdownPath("en")}): The same page in English, as Markdown.`,
        `- [AI agents and the MCP server](${agentPath("en")}): The English page as HTML.`,
        `- [API-Referenz](${agentPath("de", "api")}): Schlüssel, Routen und Fehler der HTTP-API.`,
        `- [API reference](${agentPath("en", "api")}): The same page in English.`,
    ],
    localeOfPath: localeOfAgentPath,
    path: agentPath,
    sitemap: () => agentSitemapEntries(true),
    twinPath: agentTwinPath,
};

export const INTEGRATION_SECTION: PublicSection = {
    label: msg`Integrationen`,
    llms: () => [
        `- [Integrationen](${integrationsPath("de")}): Anleitungen für KI-Assistenten, Alarme, API und CI.`,
        `- [Integrations](${integrationsPath("en")}): The same page in English.`,
    ],
    localeOfPath: localeOfIntegrationsPath,
    path: integrationsPath,
    sitemap: () => (["de", "en"] as const).map((locale) => ({ path: integrationsPath(locale) })),
    twinPath: integrationsTwinPath,
};

export const SUPPORT_SECTION: PublicSection = {
    label: msg`Hilfe`,
    llms: () => [`- [Hilfe](${supportPath("de")}): So erreicht man den Betreiber.`, `- [Support](${supportPath("en")}): The same page in English.`],
    localeOfPath: localeOfSupportPath,
    path: supportPath,
    sitemap: () => (["de", "en"] as const).map((locale) => ({ path: supportPath(locale) })),
    twinPath: supportTwinPath,
};

/** The blog, the comparisons, the integrations page, the support page, the topic pages and the agent pages, in the order the sitemap lists them. The footer and the menus place each by name. */
export const PUBLIC_SECTIONS: readonly PublicSection[] = [BLOG_SECTION, COMPARISON_SECTION, INTEGRATION_SECTION, SUPPORT_SECTION, TOPIC_SECTION, AGENT_SECTION];

/** Whether the section exists for these switches: the pages, their links and their sitemap entries all follow this. */
export const sectionLinked = (section: PublicSection, flags: SectionFlags): boolean => section.flag === undefined || flagOn(flags, section.flag);

/** The language the address of a public section, of a page with an address per language forces, or `undefined` for any other path. Whatever else is under `/en/` is English: the legal copies, and an address that leads nowhere. */
export const localeOfPublicPath = (pathname: string): BlogLocale | undefined => {
    for (const section of PUBLIC_SECTIONS) {
        const locale = section.localeOfPath(pathname);

        if (locale !== undefined) {
            return locale;
        }
    }

    return localeOfPagePath(pathname) ?? (pathname.startsWith("/en/") ? "en" : undefined);
};

/** The same page in `locale` when the path belongs to a public section or a page with an address per language (`/vergleich/a` → `/en/compare/a`) or is a legal page with an English copy, or `undefined` for any other path. */
export const twinOfPublicPath = (pathname: string, locale: BlogLocale): string | undefined => {
    for (const section of PUBLIC_SECTIONS) {
        const twin = section.twinPath(pathname, locale);

        if (twin !== undefined) {
            return twin;
        }
    }

    return pageTwinPath(pathname, locale) ?? legalTwinPath(pathname, locale);
};

/** Every address the sections list in the sitemap for these switches. */
export const publicSitemapEntries = (context: SitemapContext): SitemapEntry[] =>
    PUBLIC_SECTIONS.filter((section) => sectionLinked(section, context.flags)).flatMap((section) => section.sitemap(context));
