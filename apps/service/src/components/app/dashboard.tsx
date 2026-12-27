import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@lunora/react";
import { Link } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

import { buttonVariants } from "~/components/ui/button-variants";
import { Badge } from "~/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { planById } from "../../../lunora/plans";
import { attentionFor } from "~/lib/attention";
import type { SiteFilter } from "~/lib/site-filter";
import { matchesFilter } from "~/lib/site-filter";
import type { OverviewRow, SiteGroup } from "~/lib/site-groups";
import { groupSites } from "~/lib/site-groups";
import type { SiteRow } from "~/lib/site-row";
import { toSiteRow } from "~/lib/site-row";
import { cn } from "~/lib/utils";
import { api } from "../../../lunora/_generated/api";
import { can } from "../../../lunora/lib/permissions";
import { useMe } from "./me-context";
import { useOrgData } from "./org-data";
import { SeverityMark } from "./marks";
import { Counts, PILL, SeverityLegend } from "./sites-table";
import { Photo } from "~/components/landing/page-sheet";

/*
 * Props-only cards, like the kit's own: the route owns the data, these own the pixels. Layout answers to the width of the content
 * column (`@container` on <main>), not to the window: `@min-[60rem]:` is a wide column.
 */

const PanelTitle = ({ children, id }: { children: ReactNode; id: string }): ReactNode => (
    <CardTitle className="font-title text-title font-semibold" id={id}>
        {children}
    </CardTitle>
);

/** A figure, and the way to the websites it counts. A zero leads nowhere, so it is no link. */
const Stat = ({ filter, label, lead, of, value }: { filter: SiteFilter; label: string; lead?: boolean; of?: ReactNode; value: number }): ReactNode => {
    const className = cn(
        "group/stat grid content-start gap-1 px-6",
        lead
            ? "col-span-2 bg-surface-inverse py-5 text-on-surface-inverse @min-[40rem]:col-span-1 @min-[40rem]:row-span-2 @min-[40rem]:py-6"
            : "bg-card py-4 @min-[40rem]:py-5",
    );
    const content = (
        <>
            <span className="flex items-start justify-between gap-2">
                <span className={cn("font-figure text-figure leading-none font-medium tabular-nums", lead && "@min-[40rem]:text-5xl")}>
                    {value}
                    {of}
                </span>
                {value > 0 ? <ArrowRightIcon aria-hidden="true" className={cn("mt-1 size-4 shrink-0", lead ? "text-text-on-inverse-secondary" : "text-muted-foreground")} /> : undefined}
            </span>
            <span className={cn("text-body-sm leading-snug underline-offset-[0.2em]", lead ? "text-text-on-inverse-secondary" : "text-muted-foreground", value > 0 && "[@media(hover:hover)]:group-hover/stat:underline")}>
                {label}
            </span>
        </>
    );

    return value > 0 ? (
        // The figures share their borders, so the ring sits inside the cell.
        <Link className={cn(className, "focus-visible:outline-2 focus-visible:-outline-offset-4", lead ? "focus-visible:outline-white" : "focus-visible:outline-foreground")} search={{ state: filter }} to="/sites">
            {content}
        </Link>
    ) : (
        <div className={className}>{content}</div>
    );
};

export const StatStrip = ({ counts, total }: { counts: Record<SiteFilter, number>; total: number }): ReactNode => {
    const { t } = useLingui();

    return (
    // The figures sit in a window on the colour field, as the product windows of the start page do; the field runs edge to edge.
    <Photo className="-mx-4 -mt-8 mb-6 px-4 py-8 md:-mx-8 md:px-8 md:py-10">
    <section aria-label={t`Organisation`} className="relative grid grid-cols-2 gap-px border bg-border shadow-[0_24px_60px_-24px_rgb(60_30_10/0.4)] @min-[40rem]:grid-cols-[1.2fr_repeat(2,minmax(0,1fr))]">
        <Stat
            filter="new"
            label={t`Websites mit neuen Beobachtungen`}
            lead
            of={
                <small className="ml-0.5 font-sans text-body-sm text-text-on-inverse-secondary">
                    {" "}
                    <Trans>von {total}</Trans>
                </small>
            }
            value={counts.new}
        />
        <Stat filter="active" label={t`aktiv geprüft`} value={counts.active} />
        <Stat filter="partial" label={t`Lauf teilweise geprüft`} value={counts.partial} />
        <Stat filter="pending" label={t`Nachweis ausstehend`} value={counts.pending} />
        <Stat filter="paused" label={t`Website pausiert`} value={counts.paused} />
    </section>
    </Photo>
    );
};

export interface UsageRow {
    label: string;
    total: number;
    used: number;
}

export const UsageMeters = ({ billingLink = true, className, month, plan, rows }: { billingLink?: boolean; className?: string; month: string; plan: string; rows: readonly UsageRow[] }): ReactNode => (
    <Card aria-labelledby="use-h" className={className} role="region">
        <CardHeader className="flex flex-row flex-wrap items-baseline justify-between gap-x-4">
            <PanelTitle id="use-h">
                <Trans>Nutzung im {month}</Trans>
            </PanelTitle>
            <span className="text-body-sm text-muted-foreground">
                {billingLink ? (
                    <>
                        <Trans>Plan {plan}.</Trans>{" "}
                        <Link className="text-link underline underline-offset-[0.2em] [@media(hover:hover)]:hover:text-foreground" to="/settings/billing">
                            <Trans>Abrechnung ansehen</Trans>
                        </Link>
                    </>
                ) : (
                    <Trans>Plan {plan}</Trans>
                )}
            </span>
        </CardHeader>
        {/* As many meters per row as fit at 11rem each, so they read the same in a narrow card and a wide one. */}
        <CardContent className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-x-8 gap-y-6">
            {rows.map((row) => (
                <div className="grid gap-2" key={row.label}>
                    <div className="flex justify-between gap-4 text-body-sm tabular-nums">
                        <span>{row.label}</span>
                        <b className="font-semibold">
                            <Trans>
                                {row.used} von {row.total}
                            </Trans>
                        </b>
                    </div>
                    <div aria-hidden="true" className="h-2 overflow-hidden rounded-sm bg-track">
                        <i className="block h-full w-(--v) bg-link" style={{ "--v": `${Math.round((row.used / row.total) * 1000) / 10}%` } as CSSProperties} />
                    </div>
                </div>
            ))}
        </CardContent>
    </Card>
);

/** One chip for what keeps a site from being checked in full, from the row's own facts; an active site has none. */
const stateChip = (row: SiteRow): ReactNode => {
    if (row.partial) {
        return (
            <Badge variant="partial">
                <Trans>teilweise geprüft</Trans>
            </Badge>
        );
    }

    if (row.paused) {
        return (
            <Badge className={PILL} variant="default">
                <SeverityMark level="pause" />
                <Trans>pausiert</Trans>
            </Badge>
        );
    }

    return row.verified ? undefined : (
        <Badge className={PILL} variant="default">
            <Trans>Nachweis ausstehend</Trans>
        </Badge>
    );
};

/** What a site's row says in its middle: its state, its counts, and why it needs a person or how its last check went. */
const RowStatus = ({ entry }: { entry: OverviewRow }): ReactNode => {
    const { attention, row } = entry;
    const chip = stateChip(row);

    return (
        <div className="grid min-w-0 content-start gap-1">
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {chip}
                {row.counts ? <Counts counts={row.counts} /> : chip ? undefined : <span className="text-muted-foreground">–</span>}
                {row.newCount ? (
                    <Badge variant="new">
                        <Trans>{row.newCount} neu</Trans>
                    </Badge>
                ) : undefined}
            </span>
            <span className="text-body-sm text-muted-foreground">
                {attention?.detail ?? (row.lastRun ? <Trans>Letzter Lauf: {row.lastRun}</Trans> : <Trans>noch keine Prüfung</Trans>)}
            </span>
        </div>
    );
};

const SiteLine = ({ entry }: { entry: OverviewRow }): ReactNode => {
    const { attention, row } = entry;

    return (
        <li className="grid gap-y-3 py-4 @min-[40rem]:col-span-full @min-[40rem]:grid-cols-subgrid @min-[40rem]:items-center">
            <div className="min-w-0">
                <span className="block font-semibold">{row.name}</span>
                <span className="block font-mono text-caption wrap-anywhere text-muted-foreground">{row.address}</span>
            </div>
            <RowStatus entry={entry} />
            <Link
                className={attention ? buttonVariants({ size: "sm", variant: "outline" }) : "inline-flex min-h-8 items-center text-body-sm text-link underline @min-[40rem]:justify-self-end underline-offset-[0.2em] [@media(hover:hover)]:hover:text-foreground"}
                params={{ siteId: row.id }}
                to="/sites/$siteId"
            >
                {attention?.action.label ?? <Trans>Website ansehen</Trans>}
                <span className="sr-only"> ({row.name})</span>
            </Link>
        </li>
    );
};

const GroupHead = ({ group }: { group: SiteGroup }): ReactNode => {
    if (group.kind === "client") {
        return (
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="font-semibold">
                    {group.client ?? <Trans>Ohne Kunde</Trans>}{" "}
                    <span className="text-body-sm font-normal text-muted-foreground tabular-nums">
                        <Plural one="# Website" other="# Websites" value={group.total} />
                    </span>
                </h3>
                {group.client === undefined ? undefined : (
                    <Link className="text-body-sm text-link underline underline-offset-[0.2em] [@media(hover:hover)]:hover:text-foreground" search={{ client: group.clientKey }} to="/observations">
                        <Trans>Beobachtungen von {group.client}</Trans>
                    </Link>
                )}
            </div>
        );
    }

    return (
        <h3 className="text-caption font-semibold tracking-label text-muted-foreground uppercase">
            {group.kind === "attention" ? <Trans>Braucht Aufmerksamkeit</Trans> : <Trans>In Ordnung</Trans>} <span className="tabular-nums">· {group.rows.length}</span>
        </h3>
    );
};

/**
 * The overview's list of sites: what needs a person leads, each with the reason and one way in; the rest follows. An agency's
 * list is cut by client. The same sites were once listed twice, as an attention list and as a table.
 */
export const SitesOverview = ({ groups, total }: { groups: readonly SiteGroup[]; total: number }): ReactNode => (
    <section aria-labelledby="sites-h" className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="font-title text-title font-semibold" id="sites-h">
                <Trans>Websites</Trans> <span className="text-muted-foreground tabular-nums">{total}</span>
            </h2>
            <Link className="text-body-sm text-link underline underline-offset-[0.2em] [@media(hover:hover)]:hover:text-foreground" to="/sites">
                <Trans>Alle Websites ansehen</Trans>
            </Link>
        </div>
        {/* One set of columns for every group (subgrid), so a name, a status and a button start at the same place in all of them. */}
        <div className="grid gap-x-6 gap-y-6 @min-[40rem]:grid-cols-[minmax(0,1.1fr)_minmax(0,1.5fr)_auto]">
            {groups.map((group) => (
                <div className="grid gap-y-1 @min-[40rem]:col-span-full @min-[40rem]:grid-cols-subgrid" key={`${group.kind}:${group.client ?? ""}`}>
                    <div className="@min-[40rem]:col-span-full">
                        <GroupHead group={group} />
                    </div>
                    <ul className="divide-y border-y @min-[40rem]:col-span-full @min-[40rem]:grid @min-[40rem]:grid-cols-subgrid">
                        {group.rows.map((entry) => (
                            <SiteLine entry={entry} key={entry.row.id} />
                        ))}
                    </ul>
                </div>
            ))}
        </div>
        <SeverityLegend className="border-t-0 px-0 py-1" />
    </section>
);

export const DashboardContent = (): ReactNode => {
    const { limits, plan, ready, seats, sites } = useOrgData();
    const { organizationId, orgRole } = useMe();
    const { i18n, t } = useLingui();
    const budget = useQuery(api.runs.budget, {}, { shardKey: organizationId });

    if (!ready) {
        return <div aria-busy="true" className="grid gap-6" />;
    }

    const docs = sites.map((entry) => entry.site);
    const count = (filter: SiteFilter): number => docs.filter((site) => matchesFilter(site, filter)).length;
    const month = i18n.date(new Date(), { month: "long", timeZone: "UTC" });
    const rows: UsageRow[] = [
        { label: t`Websites`, total: limits.sites, used: docs.length },
        ...(seats === undefined ? [] : [{ label: t`Plätze im Team`, total: planById(plan.id).seats, used: seats }]),
        { label: t`Prüfungen auf Abruf`, total: limits.manualChecksPerMonth, used: budget?.used ?? 0 },
    ];
    const attention = attentionFor(docs, i18n);
    const groups = groupSites(docs.map((doc) => toSiteRow(doc, i18n)), attention);

    return (
        // `minmax(0, 1fr)`: the site table may scroll inside its column, but never widen the page.
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
            {sites.length === 0 ? (
                <Card className="items-start gap-3 px-6 py-8">
                    <p className="font-semibold">
                        <Trans>Noch keine Website.</Trans>
                    </p>
                    <p className="text-muted-foreground">
                        <Trans>Füge die erste Website hinzu. Danach bestätigst du, dass sie dir gehört, und die Prüfungen beginnen.</Trans>
                    </p>
                    {can(orgRole, "sites.create") ? (
                        <Link className={buttonVariants()} to="/sites/new">
                            <Trans>Website hinzufügen</Trans>
                        </Link>
                    ) : (
                        <p className="text-muted-foreground">
                            <Trans>Dafür brauchst du die Rolle Admin oder Inhaber.</Trans>
                        </p>
                    )}
                </Card>
            ) : (
                <StatStrip
                    counts={{ active: count("active"), new: count("new"), partial: count("partial"), paused: count("paused"), pending: count("pending") }}
                    total={docs.length}
                />
            )}
            {/* Usage lives on the billing page; here only what is close to its limit, so it is seen before it stops a check. */}
            {rows.some((row) => row.used / row.total >= 0.8) ? <UsageMeters month={month} plan={plan.name} rows={rows.filter((row) => row.used / row.total >= 0.8)} /> : undefined}
            {sites.length > 0 ? <SitesOverview groups={groups} total={docs.length} /> : undefined}
        </div>
    );
};
