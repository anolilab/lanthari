import { Trans, useLingui } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";
import { BotIcon, KeyRoundIcon, MailIcon, MessageSquareIcon, WebhookIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { PLANS } from "../../../lunora/plans";
import { PaidPlansNote } from "~/components/paid-plans-note";
import { useAgentAccess } from "~/hooks/use-agent-access";
import { toBlogLocale } from "~/lib/blog/posts";
import { joinNames } from "~/lib/intl/messages";
import { cn } from "~/lib/utils";

import { PAD, PageSheet, SheetHead } from "./page-sheet";

/** The chat services an alert can go to besides the mail (docs/alert-channels.md). Product names, so they are not translated. */
const CHAT = ["Slack", "Microsoft Teams", "Discord", "Telegram", "Google Chat"] as const;

const Tile = ({ detail, icon: Icon, name }: { detail?: ReactNode; icon: LucideIcon; name: ReactNode }): ReactNode => (
    <li className="bg-card flex min-h-22 items-center gap-3.5 px-6 py-5">
        <Icon aria-hidden="true" className="size-5.5 shrink-0" />
        <span className="font-medium">
            {name}
            {detail === undefined ? undefined : (
                <small className="text-caption text-muted-foreground block font-normal" translate="no">
                    {detail}
                </small>
            )}
        </span>
    </li>
);

/** The tile of the MCP server: the whole tile is the link to the page about it, in the visitor's language. */
const AgentTile = ({ locale }: { locale: "de" | "en" }): ReactNode => {
    const name = <Trans>KI-Agenten (MCP)</Trans>;
    const className = "bg-card hover:bg-background flex size-full min-h-22 items-center gap-3.5 px-6 py-5 font-medium";

    return (
        <li className="min-[720px]:max-[1023px]:col-span-2">
            {locale === "en" ? (
                <Link className={className} to="/en/agents">
                    <BotIcon aria-hidden="true" className="size-5.5 shrink-0" />
                    {name}
                </Link>
            ) : (
                <Link className={className} to="/ki-agenten">
                    <BotIcon aria-hidden="true" className="size-5.5 shrink-0" />
                    {name}
                </Link>
            )}
        </li>
    );
};

/** Where an alert can go. Only the channels that exist, and the plans that have them said once below the tiles. */
export const Channels = (): ReactNode => {
    const { i18n } = useLingui();
    const namesOf = (has: (plan: (typeof PLANS)[number]) => boolean): string =>
        joinNames(
            i18n,
            PLANS.filter(has).map((plan) => plan.name),
        );
    const alertPlans = namesOf((plan) => plan.limits.alerts);
    const apiPlans = namesOf((plan) => plan.limits.api);
    // The tile exists only while the MCP server is on: the page it links to answers 404 otherwise.
    const agents = useAgentAccess().enabled;

    return (
        <PageSheet aria-labelledby="channels-h" id="channels">
            <SheetHead
                dim={<Trans>Mail, Chat und Webhook.</Trans>}
                id="channels-h"
                intro={<Trans>Ab Pro kommen Alarme per Mail. Zusätzlich gehen sie an deine Chat-Kanäle oder an einen eigenen Webhook.</Trans>}
                tag={<Trans>Anbindung</Trans>}
                title={<Trans>Dort, wo du ohnehin arbeitest.</Trans>}
            />
            <ul className={cn("bg-border grid gap-px border-y min-[720px]:grid-cols-2", agents ? "min-[1024px]:grid-cols-5" : "min-[1024px]:grid-cols-4")}>
                <Tile icon={MailIcon} name={<Trans>E-Mail</Trans>} />
                <Tile detail={joinNames(i18n, [...CHAT])} icon={MessageSquareIcon} name={<Trans>Chat</Trans>} />
                <Tile icon={WebhookIcon} name={<Trans>Eigener Webhook, signiert</Trans>} />
                <Tile icon={KeyRoundIcon} name={<Trans>API und Schlüssel für Pipelines</Trans>} />
                {agents ? <AgentTile locale={toBlogLocale(i18n.locale)} /> : undefined}
            </ul>
            <p className={cn(PAD, "text-caption text-muted-foreground py-5")}>
                {alertPlans === apiPlans ? (
                    <Trans>Alarme, API und Schlüssel gibt es in {alertPlans}.</Trans>
                ) : (
                    <Trans>
                        Alarme gibt es in {alertPlans}, API und Schlüssel in {apiPlans}.
                    </Trans>
                )}
                <PaidPlansNote />{" "}
                <Trans>Berichte lassen sich in jedem Tarif als JSON und CSV exportieren und über die Druckansicht als PDF speichern.</Trans>
                {agents ? (
                    <>
                        {" "}
                        <Trans>Den MCP-Server für KI-Agenten kann jede Organisation nutzen, in jedem Tarif.</Trans>
                    </>
                ) : undefined}
            </p>
        </PageSheet>
    );
};
