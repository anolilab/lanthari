import type { I18n, MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";

import { SERVICE_NAME } from "~/brand";
import { landingStructuredData } from "~/components/landing/structured-data";
import type { BlogLocale } from "~/lib/blog/posts";
import type { PublicPageId } from "~/lib/pages/entries";
import { pagePath, pagePaths } from "~/lib/pages/entries";
import { alternateLinks, canonicalLink, pageMeta } from "~/lib/seo";

import { EXAMPLE_REPORT_INTRO } from "./example-report-page";
import { RULESET_INTRO } from "./ruleset-changes-page";

/** The heads of the pages that have an address per language: each names itself as canonical and both languages as alternates. */

const LANDING_TITLE = msg`Website-Check für Pipeline und Coding-Agent`;
const LANDING_DESCRIPTION = msg`Website-Check für Entwickler und kleine Agenturen: Die Pipeline startet ihn über die API (Pro und Agency), der Coding-Agent liest die Beobachtungen über MCP oder die API als Arbeitsauftrag, der Verlauf zeigt, was sich geändert hat. Eine Prüfung ohne Konto ist kostenlos.`;
const LANDING_DESCRIPTION_LATER = msg`Website-Check für Entwickler und kleine Agenturen: Der Coding-Agent liest die Beobachtungen über MCP als Arbeitsauftrag, der Verlauf zeigt, was sich geändert hat. Eine Prüfung ohne Konto ist kostenlos, der Plan Free auch.`;

const PAGE_HEADS: Record<Exclude<PublicPageId, "home">, { description: MessageDescriptor; title: MessageDescriptor }> = {
    check: {
        description: msg`Gib die Adresse deiner Website ein und lies den Bericht: Datenschutz, rechtliche Pflichtseiten und Technik, ohne Konto.`,
        title: msg`Website kostenlos prüfen`,
    },
    "example-report": { description: EXAMPLE_REPORT_INTRO, title: msg`Beispielbericht eines Website-Checks` },
    "ruleset-changes": { description: RULESET_INTRO, title: msg`Änderungen am Regelwerk der Website-Prüfung` },
};

const headOf = ({ description, id, locale, title }: { description: string; id: PublicPageId; locale: BlogLocale; title: string }) => ({
    links: [canonicalLink(pagePath(locale, id)), ...alternateLinks(pagePaths(id))],
    meta: pageMeta({ description, locale, path: pagePath(locale, id), title: `${title} | ${SERVICE_NAME}` }),
});

export const publicPageHead = (i18n: I18n, locale: BlogLocale, id: Exclude<PublicPageId, "home">) =>
    headOf({ description: i18n._(PAGE_HEADS[id].description), id, locale, title: i18n._(PAGE_HEADS[id].title) });

export const landingHead = (i18n: I18n, locale: BlogLocale, paidPlansOnSale: boolean) => {
    const description = i18n._(paidPlansOnSale ? LANDING_DESCRIPTION : LANDING_DESCRIPTION_LATER);

    return { ...headOf({ description, id: "home", locale, title: i18n._(LANDING_TITLE) }), scripts: landingStructuredData(i18n, description, paidPlansOnSale) };
};
