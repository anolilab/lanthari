import { Trans, useLingui } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { Badge } from "~/components/ui/badge";
import { cn } from "~/lib/utils";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import type { SiteRow } from "~/lib/site-row";
import { SEVERITY_WORD } from "~/lib/severity-word";
import { SeverityMark } from "./marks";

const COUNT_LABELS = ["hoch", "mittel", "niedrig"] as const;

export const Counts = ({ counts }: { counts: NonNullable<SiteRow["counts"]> }): ReactNode => {
    const { i18n } = useLingui();

    return (
        <span className="inline-flex gap-4">
            {counts.map((n, index) => (
                <span className="inline-flex min-w-9 items-center gap-1.5 tabular-nums" key={COUNT_LABELS[index]}>
                    <SeverityMark level={COUNT_LABELS[index] as "hoch" | "mittel" | "niedrig"} />
                    <span className="sr-only">{i18n._(SEVERITY_WORD[COUNT_LABELS[index] as "hoch" | "mittel" | "niedrig"])}: </span>
                    {i18n.number(n)}
                </span>
            ))}
        </span>
    );
};

/** One soft pill for every status: the word (and, when paused, its shape) tells them apart, never a colour. */
export const PILL = "rounded-md border-transparent bg-tint";

/** One status per site: a word and a shape, never a colour. */
const Status = ({ site }: { site: SiteRow }): ReactNode => {
    if (site.partial) {
        return (
            <>
                <Badge variant="partial">
                    <Trans>teilweise geprüft</Trans>
                </Badge>
                <span className="block text-caption text-muted-foreground">{site.partial}</span>
            </>
        );
    }

    if (site.paused) {
        return (
            <>
                <Badge className={PILL} variant="default">
                    <SeverityMark level="pause" />
                    <Trans>pausiert</Trans>
                </Badge>
                {site.pausedNote ? <span className="block text-caption text-muted-foreground">{site.pausedNote}</span> : undefined}
            </>
        );
    }

    if (!site.verified) {
        return (
            <>
                <Badge className={PILL} variant="default">
                    <Trans>Nachweis ausstehend</Trans>
                </Badge>
                <span className="block text-caption text-muted-foreground">
                    <Trans>nur einmalige Prüfung möglich</Trans>
                </span>
            </>
        );
    }

    return (
        <Badge className={PILL} variant="default">
            <Trans>aktiv</Trans>
        </Badge>
    );
};

/* A table on a wide column, a stack of cards below 40rem (where its columns stop fitting); the client column goes first, and between 40 and 64rem it moves under the name. */
const cell = "@max-[40rem]:block @max-[40rem]:p-0 @max-[40rem]:whitespace-normal";
const clientCell = `${cell} @min-[40rem]:@max-[64rem]:hidden`;
const label = "@max-[40rem]:before:block @max-[40rem]:before:text-caption @max-[40rem]:before:text-muted-foreground @max-[40rem]:before:content-[attr(data-label)]";

export const SitesTable = ({ caption, rows }: { caption: string; rows: readonly SiteRow[] }): ReactNode => {
    const { t } = useLingui();

    return (
    <Table className="@max-[40rem]:block">
        <caption className="sr-only">{caption}</caption>
        <TableHeader className="@max-[40rem]:sr-only">
            <TableRow>
                <TableHead>
                    <Trans>Website</Trans>
                </TableHead>
                <TableHead className="hidden @min-[64rem]:table-cell">
                    <Trans>Kunde</Trans>
                </TableHead>
                <TableHead>
                    <Trans>Letzter Lauf</Trans>
                </TableHead>
                <TableHead>
                    <Trans>Beobachtungen</Trans>
                </TableHead>
                <TableHead>
                    <Trans>Status</Trans>
                </TableHead>
            </TableRow>
        </TableHeader>
        <TableBody className="@max-[40rem]:block">
            {rows.map((row) => (
                <TableRow className="relative @max-[40rem]:grid @max-[40rem]:grid-cols-2 @max-[40rem]:gap-x-4 @max-[40rem]:gap-y-2 @max-[40rem]:p-4" key={row.id}>
                    <TableCell className={`${cell} p-4 font-semibold whitespace-normal @min-[56rem]:min-w-56 @max-[40rem]:col-span-2`}>
                        <Link className="after:absolute after:inset-0 [@media(hover:hover)]:hover:underline" params={{ siteId: row.id }} to="/sites/$siteId">
                            {row.name}
                        </Link>
                        <span className="block font-mono text-caption font-normal wrap-anywhere text-muted-foreground">{row.address}</span>
                        {row.client === "" ? undefined : <span className="hidden text-caption font-normal text-muted-foreground @min-[40rem]:@max-[64rem]:block">{row.client}</span>}
                    </TableCell>
                    <TableCell className={`${clientCell} p-4 ${label}`} data-label={t`Kunde`}>
                        {row.client === "" ? <span className="text-muted-foreground">–</span> : row.client}
                    </TableCell>
                    <TableCell className={`${cell} p-4 ${label}`} data-label={t`Letzter Lauf`}>
                        {row.lastRun ?? <span className="text-muted-foreground">
                            <Trans>noch keine Prüfung</Trans>
                        </span>}
                    </TableCell>
                    <TableCell className={`${cell} p-4 @max-[40rem]:col-span-2`}>
                        {/* One row, centred: the badge as an inline element with `align-middle` sat a few pixels below the counts. */}
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            {row.counts ? <Counts counts={row.counts} /> : <span className="text-muted-foreground">–</span>}
                            {row.newCount ? (
                                <Badge variant="new">
                                    <Trans>{row.newCount} neu</Trans>
                                </Badge>
                            ) : undefined}
                        </span>
                    </TableCell>
                    <TableCell className={`${cell} p-4 @max-[40rem]:col-span-2`}>
                        <Status site={row} />
                    </TableCell>
                </TableRow>
            ))}
        </TableBody>
    </Table>
    );
};

export const SeverityLegend = ({ className }: { className?: string }): ReactNode => {
    const { i18n } = useLingui();

    return (
    <p className={cn("flex flex-wrap items-center gap-x-5 gap-y-2 border-t px-6 py-4 text-caption text-muted-foreground", className)}>
        {COUNT_LABELS.map((level) => (
            <span className="inline-flex items-center gap-1.5" key={level}>
                <SeverityMark level={level} />
                {i18n._(SEVERITY_WORD[level])}
            </span>
        ))}
        <span>
            <Trans>Beobachtungen nach Schweregrad, ohne Gesamtwertung</Trans>
        </span>
    </p>
    );
};
