import type { I18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { SERVICE_NAME, SITE_URL } from "~/brand";
import { endpointOf } from "~/components/agents/agent-content";
import { FaqSheet } from "~/components/landing/faq";
import { PAD, PageSheet, SheetHead } from "~/components/landing/page-sheet";
import { PublicFrame } from "~/components/landing/public-frame";
import { buttonVariants } from "~/components/ui/button-variants";
import { useSiteFlags } from "~/hooks/use-site-flags";
import { agentPath } from "~/lib/agents/entries";
import type { BlogLocale } from "~/lib/blog/posts";
import { integrationsPath } from "~/lib/integrations/entries";
import { alternateLinks, canonicalLink, pageMeta } from "~/lib/seo";
import { cn } from "~/lib/utils";

import { AssistantBundle } from "./assistant-bundle";
import { GuideList } from "./guide-list";
import { alertGuides, assistantGuides, developmentGuides, INTEGRATION_QUESTIONS, planNote } from "./integrations-content";
import type { Guide } from "./integrations-content";

const Group = ({ children, guides, id, title }: { children: ReactNode; guides: readonly Guide[]; id: string; title: string }): ReactNode => (
    <PageSheet aria-labelledby={`${id}-h`} id={id}>
        <div className={cn(PAD, "grid gap-8 py-12 min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] min-[900px]:gap-16 min-[900px]:py-14")}>
            <div className="grid content-start gap-4">
                <h2 className="font-display text-[clamp(1.5rem,1.1rem+1.4vw,2rem)] leading-[1.1] font-medium tracking-[-0.03em] text-balance" id={`${id}-h`}>
                    {title}
                </h2>
                {children}
            </div>
            <div className="min-w-0">
                <GuideList guides={guides} />
            </div>
        </div>
    </PageSheet>
);

const groupText = "text-body-sm text-muted-foreground";

/** The assistants are listed while the MCP server is on; alerts and development do not depend on it. */
export function IntegrationsPage({ locale }: { locale: BlogLocale }): ReactNode {
    const { i18n, t } = useLingui();
    const { agentAccess, paidPlansOnSale } = useSiteFlags();
    const origin = agentAccess.enabled ? agentAccess.origin : SITE_URL;
    const groups = [
        ...(agentAccess.enabled ? [{ id: "assistants", title: t`KI-Assistenten` }, { id: "bundle", title: t`Plugin und Fragen` }] : []),
        { id: "alerts", title: t`Alarme` },
        { id: "development", title: t`Entwicklung` },
        { id: "faq", title: t`Fragen` },
    ];

    return (
        <PublicFrame>
            <PageSheet aria-labelledby="integrations-h">
                <SheetHead
                    as="h1"
                    dim={<Trans>Schritt für Schritt.</Trans>}
                    id="integrations-h"
                    intro={<Trans>Lies Ergebnisse in deinem KI-Assistenten, bekomme Alarme im Chat und starte Prüfungen aus der Pipeline.</Trans>}
                    tag={<Trans>Integrationen</Trans>}
                    title={<Trans>Lanthari in deinen Werkzeugen.</Trans>}
                />
                <nav aria-label={t`Auf dieser Seite`} className={cn(PAD, "border-t py-5")}>
                    <ul className="flex flex-wrap gap-3">
                        {groups.map((group) => (
                            <li key={group.id}>
                                <a className={buttonVariants({ size: "sm", variant: "outline" })} href={`#${group.id}`}>
                                    {group.title}
                                </a>
                            </li>
                        ))}
                    </ul>
                </nav>
            </PageSheet>
            {agentAccess.enabled ? <AssistantBundle /> : undefined}
            {agentAccess.enabled ? (
                <Group guides={assistantGuides(i18n, endpointOf(origin))} id="assistants" title={t`KI-Assistenten`}>
                    <p className={groupText}>
                        <Trans>Verbinde deinen Assistenten einmal, dann liest er die Beobachtungen deiner Websites, setzt auf Wunsch einen Status und startet eine Prüfung.</Trans>
                    </p>
                    <p className={groupText}>
                        <a className="font-semibold underline underline-offset-[0.2em]" href={agentPath(locale)}>
                            <Trans>Werkzeuge, Rechte und Grenzen im Einzelnen</Trans>
                        </a>
                    </p>
                    <p className="text-caption text-muted-foreground">
                        <Trans>Die Namen der Programme gehören ihren Herstellern. {SERVICE_NAME} ist kein Partner dieser Hersteller.</Trans>
                    </p>
                </Group>
            ) : undefined}
            <Group guides={alertGuides(i18n)} id="alerts" title={t`Alarme`}>
                <p className={groupText}>
                    <Trans>Nach einer Prüfung meldet {SERVICE_NAME}, was neu ist, dort, wo dein Team arbeitet. Kanäle richten Inhaber und Admins ein.</Trans>
                </p>
                <p className={groupText}>{planNote(i18n, "alerts", paidPlansOnSale)}</p>
            </Group>
            <Group guides={developmentGuides({ agents: agentAccess.enabled, i18n, locale, origin })} id="development" title={t`Entwicklung`}>
                <p className={groupText}>
                    <Trans>Für Skripte, Pipelines und die Aufgabenliste deines Teams.</Trans>
                </p>
                <p className={groupText}>{planNote(i18n, "api", paidPlansOnSale)}</p>
            </Group>
            <FaqSheet id="faq" items={INTEGRATION_QUESTIONS} />
        </PublicFrame>
    );
}

export const integrationsHead = (i18n: I18n, locale: BlogLocale) => {
    const path = integrationsPath(locale);

    return {
        links: [canonicalLink(path), ...alternateLinks({ de: integrationsPath("de"), en: integrationsPath("en") })],
        meta: pageMeta({
            description: i18n._(msg`Anleitungen: Lanthari mit ChatGPT, Claude und anderen KI-Assistenten verbinden, Alarme in den Chat schicken, Prüfungen aus der CI starten.`),
            locale,
            path,
            title: `${i18n._(msg`Integrationen`)} | ${SERVICE_NAME}`,
        }),
    };
};
