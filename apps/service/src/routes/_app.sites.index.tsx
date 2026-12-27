import { Trans, useLingui } from "@lingui/react/macro";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { useMe } from "~/components/app/me-context";
import { PageHead } from "~/components/app/page-head";
import { ScrollRow } from "~/components/app/scroll-row";
import { SeverityLegend, SitesTable } from "~/components/app/sites-table";
import { Card, CardContent } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { OptionSelect } from "~/components/ui/option-select";
import { useOrgData } from "~/components/app/org-data";
import { buttonVariants } from "~/components/ui/button-variants";
import { sitesInPlan } from "~/lib/intl/messages";
import type { SiteFilter } from "~/lib/site-filter";
import { matchesFilter, SITE_FILTER_LABEL, SITE_FILTERS } from "~/lib/site-filter";
import { toSiteRow } from "~/lib/site-row";
import { can } from "../../lunora/lib/permissions";

/** Filter and search live in the URL, so a filtered list can be shared and Back restores it. */
interface SitesSearch {
    client?: string;
    q?: string;
    /** The figures of the overview lead here with one. */
    state?: SiteFilter;
}

export const Route = createFileRoute("/_app/sites/")({
    component: SitesPage,
    validateSearch: (search: Record<string, unknown>): SitesSearch => ({
        client: typeof search["client"] === "string" && search["client"] !== "" ? search["client"] : undefined,
        q: typeof search["q"] === "string" && search["q"] !== "" ? search["q"] : undefined,
        state: SITE_FILTERS.find((filter) => filter === search["state"]),
    }),
});

const chip =
    "inline-flex min-h-9 shrink-0 items-center gap-2 rounded-sm border border-input bg-card px-3 text-body-sm group aria-[current=page]:border-foreground aria-[current=page]:bg-surface-inverse aria-[current=page]:text-on-surface-inverse [@media(hover:hover)]:hover:bg-muted [@media(hover:hover)]:aria-[current=page]:hover:bg-surface-inverse";

const FilterChip = ({ children, count, selected }: { children: ReactNode; count: number; selected?: string }): ReactNode => (
    // The router adds aria-current="page" to whatever it thinks is active and cannot be overridden, so
    // "active" is made exact: a chip is current only when its filter is the whole search of the URL.
    <Link
        activeOptions={{ exact: true, explicitUndefined: false }}
        className={chip}
        search={(previous) => ({ q: previous.q, client: selected, state: previous.state })}
        to="/sites"
    >
        {children}
        <span className="tabular-nums text-muted-foreground group-aria-[current=page]:text-text-on-inverse-secondary">{count}</span>
    </Link>
);

function SitesPage() {
    const { client: selected, q, state } = Route.useSearch();
    const { limits, ready, sites } = useOrgData();
    const { i18n, t } = useLingui();
    const all = sites.map((entry) => toSiteRow(entry.site, i18n));
    const inState = new Set(sites.filter((entry) => state === undefined || matchesFilter(entry.site, state)).map((entry) => String(entry.site._id)));
    const keyOf = (site: (typeof all)[number]): string => site.clientKey;
    const clients = [...new Map(all.filter((site) => site.client !== "").map((site) => [keyOf(site), site.client] as const))]
        .toSorted((a, b) => a[1].localeCompare(b[1]))
        .map(([key, client]) => ({ client, count: all.filter((site) => keyOf(site) === key).length, key }));
    const open = sites.filter((entry) => entry.site.verification.state !== "verified").length;
    const navigate = useNavigate({ from: Route.fullPath });
    const { orgRole } = useMe();
    const needle = q?.trim().toLowerCase() ?? "";
    const rows = all.filter(
        (site) =>
            inState.has(site.id) &&
            (selected === undefined || keyOf(site) === selected) &&
            (needle === "" || site.name.toLowerCase().includes(needle) || site.address.toLowerCase().includes(needle)),
    );

    return (
        <>
            <PageHead
                action={
                    // An empty list has its own button in the empty state: one primary action per view.
                    can(orgRole, "sites.create") && ready && all.length > 0 ? (
                        <>
                            {/* One open proof has its own page; for several there is one that holds all codes. */}
                            {open > 1 ? (
                                <Link className={buttonVariants({ variant: "outline" })} to="/sites/proofs">
                                    <Trans>{open} offene Nachweise</Trans>
                                </Link>
                            ) : undefined}
                            <Link className={buttonVariants()} to="/sites/new">
                                <Trans>Website hinzufügen</Trans>
                            </Link>
                        </>
                    ) : undefined
                }
                subtitle={ready ? sitesInPlan(i18n, all.length, limits.sites) : undefined}
                title={t`Websites`}
            />
            <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
                <nav aria-label={t`Nach Kunde filtern`} className="-mx-4 max-w-[calc(100%+2rem)] md:mx-0 md:max-w-none">
                    <ScrollRow className="gap-2 px-4 pb-1 [scrollbar-width:none] md:flex-wrap md:overflow-visible md:px-0 md:pb-0" current={selected}>
                        <FilterChip count={all.length}>
                            <Trans>Alle</Trans>
                        </FilterChip>
                        {clients.map(({ client, count, key }) => (
                            <FilterChip count={count} key={key} selected={key}>
                                {client}
                            </FilterChip>
                        ))}
                    </ScrollRow>
                </nav>
                <search className="flex w-full flex-wrap gap-3 @min-[40rem]:w-auto @min-[40rem]:flex-nowrap">
                    <OptionSelect
                        aria-label={t`Nach Zustand filtern`}
                        className="w-full @min-[40rem]:w-auto"
                        onValueChange={(next) => void navigate({ replace: true, search: (previous) => ({ ...previous, state: next === "" ? undefined : next }) })}
                        value={state ?? ""}
                    >
                        <option value="">{t`Alle Zustände`}</option>
                        {SITE_FILTERS.map((filter) => (
                            <option key={filter} value={filter}>
                                {i18n._(SITE_FILTER_LABEL[filter])}
                            </option>
                        ))}
                    </OptionSelect>
                    <label className="sr-only" htmlFor="site-search">
                        <Trans>Website suchen</Trans>
                    </label>
                    <Input
                        autoComplete="off"
                        className="@min-[40rem]:w-72"
                        defaultValue={q ?? ""}
                        id="site-search"
                        onChange={(event) => {
                            const value = event.target.value;

                            void navigate({ replace: true, search: (previous) => ({ ...previous, q: value === "" ? undefined : value }) });
                        }}
                        placeholder={t`Name oder Adresse suchen`}
                        type="search"
                    />
                </search>
            </div>
            <Card aria-label={t`Liste der Websites`} className="gap-0 border-t-2 border-t-foreground py-0" role="region">
                {!ready ? (
                    <CardContent aria-busy="true" className="px-6 py-10 text-muted-foreground">
                        <Trans>Websites werden geladen …</Trans>
                    </CardContent>
                ) : all.length === 0 ? (
                    <CardContent className="grid justify-items-start gap-3 px-6 py-10">
                        <p className="font-semibold">
                            <Trans>Noch keine Website.</Trans>
                        </p>
                        <p className="text-muted-foreground">
                            <Trans>Füge die erste Website hinzu. Danach bestätigst du, dass sie dir gehört.</Trans>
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
                    </CardContent>
                ) : rows.length === 0 ? (
                    <CardContent className="grid justify-items-start gap-3 px-6 py-10">
                        <p className="font-semibold">
                            <Trans>Keine Website gefunden.</Trans>
                        </p>
                        <p className="text-muted-foreground">
                            <Trans>Für diese Auswahl gibt es keine Website.</Trans>
                        </p>
                        <Link className="text-link underline underline-offset-[0.2em] [@media(hover:hover)]:hover:text-foreground" search={{}} to="/sites">
                            <Trans>Auswahl zurücksetzen</Trans>
                        </Link>
                    </CardContent>
                ) : (
                    <>
                        <CardContent className="p-0">
                            <SitesTable caption={t`Alle Websites der Organisation`} rows={rows} />
                        </CardContent>
                        <SeverityLegend />
                    </>
                )}
            </Card>
        </>
    );
}
