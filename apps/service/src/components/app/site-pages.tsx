import { Trans, useLingui } from "@lingui/react/macro";
import { useMutation, useQuery } from "@lunora/react";
import { useState } from "react";
import type { ReactNode } from "react";

import { Field } from "~/components/app/field";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import type { Shard } from "~/components/app/me-context";
import { errorMessage } from "~/lib/errors";
import { asSiteId } from "~/lib/ids";
import { lastReadOn, listMadeOn, pagesCovered, pagesOfSite, sectionPages } from "~/lib/intl/messages";
import { formatWhen } from "~/lib/site-row";
import { api } from "../../../lunora/_generated/api";
import type { InventorySummary } from "../../../lunora/inventory";

/*
 * "Seiten der Website": every page the check knows of, where the list came from, how much of it was read lately and the biggest
 * sections, with a search from which a page can be pinned. The check reads a part of the list each time (the pages never read
 * first), so this is also where a person sees how far a few checks have come.
 */

interface Props {
    canManage: boolean;
    /** The site's address: a typed path becomes an address on it. */
    origin: string;
    /** The paths already pinned, and how many the plan allows. */
    pinned: ReadonlyArray<string>;
    pinnedLimit: number;
    shard: Shard;
    siteId: string;
}

/** The path and query of an address, the way a person writes a pinned page. */
const pathOf = (url: string): string => {
    try {
        const { pathname, search } = new URL(url);

        return `${pathname}${search}`;
    } catch {
        return url;
    }
};

/** The address prefix a search for `typed` means on the site: `/blog` and `blog` both look under `/blog`. */
const prefixOf = (origin: string, typed: string): string | undefined => {
    const clean = typed.trim();

    return clean === "" ? undefined : `${origin.replace(/\/$/, "")}${clean.startsWith("/") ? "" : "/"}${clean}`;
};

const Chunk = ({ after, canPin, onMore, onPin, pinned, prefix, shard, siteId }: { after: string | undefined; canPin: boolean; onMore: (cursor: string) => void; onPin: (path: string) => void; pinned: ReadonlySet<string>; prefix: string | undefined; shard: Shard; siteId: string }): ReactNode => {
    const { i18n } = useLingui();
    const result = useQuery(api.inventory.list, { after, prefix, siteId: asSiteId(siteId) }, { ...shard, onError: () => undefined });

    if (result === undefined) {
        return (
            <li aria-busy="true" className="px-4 py-2 text-body-sm text-muted-foreground">
                <Trans>Lädt …</Trans>
            </li>
        );
    }

    const last = result.rows.at(-1);

    return (
        <>
            {result.rows.map((row) => {
                const path = pathOf(row.url);

                return (
                    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2" key={row.url}>
                        <div className="grid min-w-0 gap-0.5">
                            <span className="font-mono text-body-sm break-all">{path}</span>
                            <span className="text-caption text-muted-foreground">
                                {row.lastCheckedAt === null ? <Trans>noch nie gelesen</Trans> : lastReadOn(i18n, formatWhen(row.lastCheckedAt, i18n))}
                            </span>
                        </div>
                        {canPin && !pinned.has(path) ? (
                            <Button onClick={() => onPin(path)} size="sm" variant="outline">
                                <Trans>Anheften</Trans>
                                <span className="sr-only">: {path}</span>
                            </Button>
                        ) : undefined}
                    </li>
                );
            })}
            {result.more && last ? (
                <li className="px-4 py-2">
                    <Button onClick={() => onMore(last.url)} size="sm" variant="outline">
                        <Trans>Weitere Seiten zeigen</Trans>
                    </Button>
                </li>
            ) : undefined}
        </>
    );
};

/** How many pages, where the list came from, how much of it was read lately and the biggest sections. */
const Overview = ({ summary }: { summary: InventorySummary }): ReactNode => {
    const { i18n } = useLingui();

    return (
        <>
            <div className="grid gap-1">
                <p className="font-semibold">{pagesOfSite(i18n, summary.known)}</p>
                <p className="text-body-sm text-muted-foreground">
                    {summary.source === "links" ? <Trans>Gefunden über die Links der gelesenen Seiten, weil die Website keine brauchbare Sitemap hat.</Trans> : <Trans>Aus der Sitemap der Website.</Trans>}
                    {summary.truncated ? (
                        <>
                            {" "}
                            <Trans>Die Liste ist an ihrer Obergrenze abgeschnitten.</Trans>
                        </>
                    ) : undefined}
                </p>
                <p className="text-body-sm text-muted-foreground">{pagesCovered(i18n, summary.checkedRecently, summary.known)}</p>
                {summary.at === null ? undefined : <p className="text-caption text-muted-foreground">{listMadeOn(i18n, formatWhen(summary.at, i18n))}</p>}
            </div>
            {summary.sections.length > 0 ? (
                <div className="grid gap-1">
                    <h3 className="text-body-sm font-semibold">
                        <Trans>Bereiche</Trans>
                    </h3>
                    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-muted-foreground">
                        {summary.sections.map((entry) => (
                            <li className="font-mono [overflow-wrap:anywhere]" key={entry.section}>
                                {sectionPages(i18n, entry.section, entry.count)}
                            </li>
                        ))}
                    </ul>
                </div>
            ) : undefined}
        </>
    );
};

/** The search over the list, and the pages that match it a chunk at a time, each with a button to pin it. */
const PageSearch = ({ canManage, origin, pinned, pinnedLimit, shard, siteId }: Props): ReactNode => {
    const { i18n, t } = useLingui();
    const { mutate: pin } = useMutation(api.sites.addPage);
    const [typed, setTyped] = useState("");
    const [cursors, setCursors] = useState<string[]>([]);
    const [failure, setFailure] = useState<string>();
    const prefix = prefixOf(origin, typed);
    const pinnedSet = new Set(pinned);

    const pinPage = async (path: string): Promise<void> => {
        setFailure(undefined);

        try {
            await pin({ path, siteId: asSiteId(siteId) }, shard);
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    return (
        <>
            <Field hint={t`Zum Beispiel /blog: es werden die Seiten gezeigt, deren Adresse so beginnt.`} id="site-pages-search" label={t`Seiten suchen`}>
                <Input
                    autoCapitalize="none"
                    autoComplete="off"
                    id="site-pages-search"
                    onChange={(event) => {
                        setTyped(event.target.value);
                        setCursors([]);
                    }}
                    spellCheck={false}
                    type="search"
                    value={typed}
                />
            </Field>
            {failure ? (
                <p className="font-semibold text-destructive" role="alert">
                    {failure}
                </p>
            ) : undefined}
            <ul className="divide-y rounded-md border">
                {[undefined, ...cursors].map((cursor) => (
                    <Chunk
                        after={cursor}
                        canPin={canManage && pinned.length < pinnedLimit}
                        key={cursor ?? "first"}
                        onMore={(next) => setCursors((list) => (new Set(list).has(next) ? list : [...list, next]))}
                        onPin={(path) => void pinPage(path)}
                        pinned={pinnedSet}
                        prefix={prefix}
                        shard={shard}
                        siteId={siteId}
                    />
                ))}
            </ul>
        </>
    );
};

export const SitePages = (props: Props): ReactNode => {
    const summary = useQuery(api.inventory.summary, { siteId: asSiteId(props.siteId) }, { ...props.shard, onError: () => undefined });

    return (
        <Card aria-labelledby="site-pages-h" role="region">
            <CardHeader>
                <CardTitle className="font-title text-title font-semibold" id="site-pages-h">
                    <Trans>Seiten der Website</Trans>
                </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
                {summary === undefined ? (
                    <p aria-busy="true" className="text-body-sm text-muted-foreground">
                        <Trans>Lädt …</Trans>
                    </p>
                ) : summary.known === 0 ? (
                    <p className="text-muted-foreground">
                        <Trans>Die Prüfung kennt noch keine Seiten dieser Website. Die Liste entsteht bei der ersten Prüfung.</Trans>
                    </p>
                ) : (
                    <>
                        <Overview summary={summary} />
                        <PageSearch {...props} />
                    </>
                )}
            </CardContent>
        </Card>
    );
};
