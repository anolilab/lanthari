import type { I18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@lunora/react";
import { Link, useParams, useRouterState } from "@tanstack/react-router";
import { BellDot } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import { buttonVariants } from "~/components/ui/button-variants";
import { cn } from "~/lib/utils";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "~/components/ui/sheet";
import { authClient } from "~/auth-client";
import { api } from "../../../lunora/_generated/api";
import type { FeedEntry } from "../../../lunora/activity";
import type { FeedDay, FeedGroup } from "~/lib/feed-groups";
import { feedDays } from "~/lib/feed-groups";
import { useMe } from "./me-context";
import { useOrgData } from "./org-data";
import { activityLabel, pagesRead } from "~/lib/intl/messages";
import { asRunId, asSiteId } from "~/lib/ids";

/*
 * The activity panel (plan 016): what happened, next to the page it happened on. From 80rem it is the third column,
 * outside the white sheet, open unless the person closed it (remembered in this browser). Below that it is a sheet from
 * the right, opened from the "Aktivität" button in the page header. Its content follows the page: a site's entries on a
 * site page, a run's summary on a run page, the organisation's feed everywhere else. The setup page has none.
 */

const WIDE = "(min-width: 80rem)";
const CHANNEL_NAMES: Readonly<Record<string, string>> = { discord: "Discord", googlechat: "Google Chat", slack: "Slack", teams: "Microsoft Teams", telegram: "Telegram", webhook: "Webhook" };
const OPEN_KEY = "lanthari.activity.open";
const SEEN_KEY = "lanthari.activity.seen";

const read = (key: string): string | null => {
    try {
        return globalThis.localStorage.getItem(key);
    } catch {
        return null;
    }
};

const write = (key: string, value: string): void => {
    try {
        globalThis.localStorage.setItem(key, value);
    } catch {
        // Private mode or blocked storage: the panel works, it only forgets.
    }
};

const subscribeWide = (onChange: () => void): (() => void) => {
    const query = globalThis.matchMedia(WIDE);

    query.addEventListener("change", onChange);

    return () => query.removeEventListener("change", onChange);
};

/** True at 80rem and wider. The server renders the narrow frame; the panel appears after hydration. */
const useWide = (): boolean =>
    useSyncExternalStore(
        subscribeWide,
        () => globalThis.matchMedia(WIDE).matches,
        () => false,
    );

interface ActivityState {
    /** Whether the panel is shown: the column when wide, the sheet when narrow. */
    shown: boolean;
    toggle: () => void;
    unseen: number;
}

const ActivityContext = createContext<ActivityState | undefined>(undefined);

/** Only on the pages a panel belongs to: not in the setup flow, which wants the whole width. */
const usePanelRoute = (): boolean => !useRouterState({ select: (state) => ["/sites/import", "/sites/new", "/sites/proofs"].includes(state.location.pathname) });

export const ActivityProvider = ({ children }: { children: ReactNode }): ReactNode => {
    const { organizationId, userId } = useMe();
    const wide = useWide();
    const [columnOpen, setColumnOpen] = useState(true);
    const [sheetOpen, setSheetOpen] = useState(false);
    const [seen, setSeen] = useState(0);
    const feed = useQuery(api.activity.forOrganization, {}, { shardKey: organizationId });
    const newest = feed?.entries[0]?.createdAt ?? 0;

    // Browser storage after hydration, so the server and the first client render agree.
    useEffect(() => {
        // react-doctor-disable-next-line react-hooks-js/set-state-in-effect -- reads browser storage after hydration so the server and first client render agree
        setColumnOpen(read(OPEN_KEY) !== "closed");
        setSeen(Number(read(SEEN_KEY) ?? 0) || 0);
    }, []);

    const shown = wide ? columnOpen : sheetOpen;

    // What the person has looked at counts as seen: the panel open means read.
    useEffect(() => {
        if (shown && newest > seen) {
            // react-doctor-disable-next-line react-hooks-js/set-state-in-effect -- marks the newest entry as seen once the panel is open, then persists it to browser storage
            setSeen(newest);
            write(SEEN_KEY, String(newest));
        }
    }, [newest, seen, shown]);

    const toggle = useCallback(() => {
        if (wide) {
            write(OPEN_KEY, columnOpen ? "closed" : "open");
            setColumnOpen(!columnOpen);
        } else {
            setSheetOpen((open) => !open);
        }
    }, [columnOpen, wide]);

    const unseen = (feed?.entries ?? []).filter((entry) => entry.createdAt > seen && entry.actorId !== userId).length;
    const value = useMemo(() => ({ shown, toggle, unseen }), [shown, toggle, unseen]);

    return (
        <ActivityContext.Provider value={value}>
            {children}
            {wide ? undefined : (
                <Sheet onOpenChange={setSheetOpen} open={sheetOpen}>
                    <SheetContent className="w-[min(22rem,100vw)] gap-0 overflow-y-auto overscroll-contain bg-sidebar p-0" side="right">
                        <SheetHeader className="border-b px-4 pt-4 pb-3">
                            <SheetTitle className="font-table-head text-table-head font-semibold tracking-table-head text-muted-foreground uppercase">
                                <Trans>Aktivität</Trans>
                            </SheetTitle>
                            <SheetDescription className="sr-only">
                                <Trans>Was in dieser Organisation passiert ist</Trans>
                            </SheetDescription>
                        </SheetHeader>
                        <ActivityContent />
                    </SheetContent>
                </Sheet>
            )}
        </ActivityContext.Provider>
    );
};

const useActivity = (): ActivityState | undefined => useContext(ActivityContext);

/** The header button: shows or hides the panel, with the count of entries others made since it was last open. */
export const ActivityToggle = ({ compact = false }: { compact?: boolean }): ReactNode => {
    const state = useActivity();
    const { i18n } = useLingui();
    const onPanelRoute = usePanelRoute();

    if (!state || !onPanelRoute) {
        return undefined;
    }

    const count =
        state.unseen > 0 ? (
            <span aria-hidden="true" className="min-w-5 rounded-full bg-foreground px-1.5 text-center text-caption leading-5 font-semibold text-background tabular-nums">
                {state.unseen > 99 ? "99+" : state.unseen}
            </span>
        ) : undefined;

    // In the phone's top bar: the mark and the count only, so the button does not take a row of its own on every page.
    if (compact) {
        return (
            <button
                aria-expanded={state.shown}
                aria-label={activityLabel(i18n, state.unseen)}
                className="relative inline-flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                onClick={state.toggle}
                type="button"
            >
                <BellDot aria-hidden="true" className="size-5" />
                {count ? <span className="absolute -top-0.5 -right-0.5">{count}</span> : undefined}
            </button>
        );
    }

    return (
        <button
            aria-expanded={state.shown}
            aria-label={activityLabel(i18n, state.unseen)}
            className={cn(buttonVariants({ variant: "outline" }), "hidden md:inline-flex")}
            onClick={state.toggle}
            type="button"
        >
            <Trans>Aktivität</Trans>
            {count}
        </button>
    );
};

/** The third column at 80rem and wider, on the paper beside the sheet. Nothing when closed, narrow, or in the setup flow. */
export const ActivityAside = (): ReactNode => {
    const state = useActivity();
    const wide = useWide();
    const onPanelRoute = usePanelRoute();

    if (!state?.shown || !wide || !onPanelRoute) {
        return undefined;
    }

    return (
        <aside aria-labelledby="activity-h" className="sticky top-2 m-2 ms-0 flex h-[calc(100svh-1rem)] w-64 shrink-0 flex-col overflow-y-auto overscroll-contain border bg-card px-1 text-foreground">
            <h2 className="px-3 pt-5 pb-2 font-table-head text-table-head font-semibold tracking-table-head text-muted-foreground uppercase" id="activity-h">
                <Trans>Aktivität</Trans>
            </h2>
            <ActivityContent />
        </aside>
    );
};

/** Which feed the page shows: a run's, a site's, or the organisation's. */
const ActivityContent = (): ReactNode => {
    const params = useParams({ strict: false }) as { runId?: string; siteId?: string };

    if (params.runId) {
        return <RunFeed runId={params.runId} />;
    }

    if (params.siteId) {
        return <SiteFeed siteId={params.siteId} />;
    }

    return <OrganizationFeed />;
};

const OrganizationFeed = (): ReactNode => {
    const { organizationId } = useMe();
    const feed = useQuery(api.activity.forOrganization, {}, { shardKey: organizationId });

    return <EntryList empty={<Trans>Noch nichts passiert. Hier erscheint, was geprüft, geändert und verschickt wird.</Trans>} entries={feed?.entries} />;
};

const SiteFeed = ({ siteId }: { siteId: string }): ReactNode => {
    const { organizationId } = useMe();
    const [failed, setFailed] = useState(false);
    const entries = useQuery(api.activity.forSite, { siteId: asSiteId(siteId) }, { onError: () => setFailed(true), shardKey: organizationId });

    // A website that is not there has no feed of its own: the organisation's, while the page says what is missing.
    if (failed && entries === undefined) {
        return <OrganizationFeed />;
    }

    return <EntryList empty={<Trans>Zu dieser Website ist noch nichts passiert.</Trans>} entries={entries} hideSite />;
};

const RunFeed = ({ runId }: { runId: string }): ReactNode => {
    const { organizationId } = useMe();
    const [failed, setFailed] = useState(false);
    const run = useQuery(api.activity.forRun, { runId: asRunId(runId) }, { onError: () => setFailed(true), shardKey: organizationId });

    if (failed && run === undefined) {
        return <OrganizationFeed />;
    }

    return (
        <>
            {run ? (
                <dl className="mx-3 mb-3 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 rounded-md bg-card px-3 py-3 text-body-sm shadow-[0_0_0_1px_var(--color-rule)]">
                    <dt>
                        <Trans>Neu seit der letzten Prüfung</Trans>
                    </dt>
                    <dd className="text-right font-semibold tabular-nums">{run.summary.new}</dd>
                    <dt>
                        <Trans>Nicht mehr gefunden</Trans>
                    </dt>
                    <dd className="text-right font-semibold tabular-nums">{run.summary.fixed}</dd>
                    <dt>
                        <Trans>Nicht geprüft</Trans>
                    </dt>
                    <dd className="text-right font-semibold tabular-nums">{run.summary.notTested}</dd>
                </dl>
            ) : undefined}
            <EntryList empty={<Trans>Zu dieser Prüfung gibt es keine Einträge.</Trans>} entries={run?.entries} hideSite />
        </>
    );
};

const EntryList = ({ empty, entries, hideSite = false }: { empty: ReactNode; entries: readonly FeedEntry[] | undefined; hideSite?: boolean }): ReactNode => {
    const { i18n } = useLingui();

    if (entries === undefined) {
        return (
            <p aria-busy="true" className="px-3 text-body-sm text-muted-foreground">
                <Trans>Lädt …</Trans>
            </p>
        );
    }

    if (entries.length === 0) {
        return <p className="px-3 text-body-sm text-muted-foreground">{empty}</p>;
    }

    return (
        <div className="grid gap-1">
            {feedDays(entries, Date.now()).map(({ day, groups }) => (
                <section key={String(day)}>
                    <h3 className="px-3 pt-3 pb-1 text-caption font-semibold tracking-label text-muted-foreground uppercase">{dayLabel(day, i18n)}</h3>
                    <ol className="grid gap-px">
                        {groups.map((group) => (
                            <EntryRow entries={group} hideSite={hideSite} key={group[0]._id} />
                        ))}
                    </ol>
                </section>
            ))}
        </div>
    );
};

const useNames = (): ReadonlyMap<string, string> => {
    const { data: organization } = authClient.useActiveOrganization();

    return useMemo(() => new Map((organization?.members ?? []).map((member) => [member.userId, member.user.name || member.user.email])), [organization]);
};

/** Actions whose own text says who acted, so the line adds no name in front of it. */
const ACTIONS_WITHOUT_ACTOR: ReadonlySet<string> = new Set(["client.joined"]);

/** One line of the list: what happened, to which website, how long ago; with `×n` and every website when neighbours said the same. */
const EntryRow = ({ entries, hideSite }: { entries: FeedGroup; hideSite: boolean }): ReactNode => {
    const { i18n } = useLingui();
    const names = useNames();
    const { sites } = useOrgData();
    const [entry] = entries;
    const siteNames = [
        ...new Set(
            entries.flatMap((item) => {
                const name = item.subjectType === "site" && item.subjectId ? sites.find((row) => String(row.site._id) === item.subjectId)?.site.name : undefined;

                return name === undefined ? [] : [name];
            }),
        ),
    ];
    const who = entry.actorId === "system" || entry.actorId === "recipient" || ACTIONS_WITHOUT_ACTOR.has(entry.action) ? undefined : names.get(entry.actorId);
    const { href, text } = describe(entry);
    const body = (
        <>
            <span className="block text-body-sm">
                {who ? <span className="font-semibold">{who} </span> : undefined}
                {text}
                {entries.length > 1 ? <span className="ms-1.5 font-semibold text-muted-foreground tabular-nums">×{entries.length}</span> : undefined}
            </span>
            <span className="block text-caption text-muted-foreground">
                {!hideSite && siteNames.length > 0 ? `${siteNames.join(", ")} · ` : ""}
                <time dateTime={new Date(entry.createdAt).toISOString()} title={i18n.date(new Date(entry.createdAt), { dateStyle: "medium", timeStyle: "short" })}>
                    {relative(entry.createdAt, i18n.locale)}
                </time>
            </span>
        </>
    );

    return (
        <li>
            {href ? (
                <Link className="block rounded-md px-3 py-2 hover:bg-tint focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring" params={href.params as never} to={href.to as never}>
                    {body}
                </Link>
            ) : (
                <div className="px-3 py-2">{body}</div>
            )}
        </li>
    );
};

/** The heading of a day of the list: "Heute", "Gestern", or the date. */
const dayLabel = (day: FeedDay["day"], i18n: I18n): string => {
    if (day === "today") {
        return i18n._(msg`Heute`);
    }

    return day === "yesterday" ? i18n._(msg`Gestern`) : i18n.date(new Date(day), { dateStyle: "medium" });
};

/** "vor 5 Minuten", in the interface language. */
const relative = (at: number, locale: string): string => {
    const seconds = Math.round((at - Date.now()) / 1000);
    const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    const steps: [Intl.RelativeTimeFormatUnit, number][] = [
        ["second", 60],
        ["minute", 60],
        ["hour", 24],
        ["day", 7],
        ["week", 4.35],
        ["month", 12],
    ];
    let value = seconds;

    for (const [unit, size] of steps) {
        if (Math.abs(value) < size) {
            return format.format(unit === "second" ? Math.min(value, -1) : value, unit);
        }

        value = Math.round(value / size);
    }

    return format.format(value, "year");
};

type Target = { href?: { params?: Record<string, string>; to: string } };

const number = (value: unknown): number => (typeof value === "number" ? value : 0);

/** " · 60 von 380 bekannten Seiten gelesen" after a finished check that counted its pages; nothing for one that did not. */
const PagesRead = ({ known, read }: { known: number; read: number }): ReactNode => {
    const { i18n } = useLingui();

    return known > 0 ? ` · ${pagesRead(i18n, read, known)}` : undefined;
};

/** One line of what happened, and where it leads. */
const describe = (entry: FeedEntry): Target & { text: ReactNode } => {
    const site = entry.subjectId;
    const runId = typeof entry.meta["runId"] === "string" ? entry.meta["runId"] : undefined;
    const toSite = site ? { href: { params: { siteId: site }, to: "/sites/$siteId" } } : {};
    const toRun = site && runId ? { href: { params: { runId, siteId: site }, to: "/sites/$siteId/runs/$runId" } } : toSite;
    const counts = (entry.meta["counts"] ?? {}) as { high?: number };
    const clientId = typeof entry.meta["clientId"] === "string" ? entry.meta["clientId"] : undefined;
    const toClient = clientId ? { params: { clientId }, to: "/clients/$clientId" } : { to: "/clients" };

    switch (entry.action) {
        case "run.started": {
            // A key is no member of the organisation, so the entry has no name in front of it: it says what started the check.
            if (entry.meta["via"] === "api") {
                return { ...toSite, text: <Trans>Ein API-Schlüssel hat eine Prüfung gestartet</Trans> };
            }

            return { ...toSite, text: entry.meta["via"] === "mcp" ? <Trans>hat über ein Programm eine Prüfung gestartet</Trans> : <Trans>hat eine Prüfung gestartet</Trans> };
        }
        case "run.finished": {
            const fresh = number(entry.meta["newCount"]);
            const high = number(counts.high);

            const pages = <PagesRead known={number(entry.meta["pagesKnown"])} read={number(entry.meta["pagesRead"])} />;

            // The address led to another website: nothing was judged, so "nothing new" would read as good news.
            if (entry.meta["notJudged"] === true) {
                return { ...toRun, text: <Trans>Prüfung fertig, nichts beurteilt: Die Adresse führt auf eine andere Website</Trans> };
            }

            return {
                ...toRun,
                text:
                    fresh > 0 ? (
                        <>
                            <Trans>
                                Prüfung fertig, <Plural one="# neue Beobachtung" other="# neue Beobachtungen" value={fresh} />
                                {high > 0 ? <Plural one=", # davon hoch" other=", # davon hoch" value={high} /> : ""}
                            </Trans>
                            {pages}
                        </>
                    ) : (
                        <>
                            <Trans>Prüfung fertig, nichts Neues</Trans>
                            {pages}
                        </>
                    ),
            };
        }
        case "page.changed": {
            return { ...toRun, text: <Plural one="Prüfung fertig, # Seite hat sich geändert" other="Prüfung fertig, # Seiten haben sich geändert" value={number(entry.meta["count"])} /> };
        }
        case "run.failed": {
            return { ...toRun, text: entry.meta["reason"] === "site_unreachable" ? <Trans>Prüfung fehlgeschlagen: Website nicht erreichbar</Trans> : <Trans>Prüfung fehlgeschlagen</Trans> };
        }
        case "alert.sent": {
            const recipients = number(entry.meta["recipients"]);
            const channel = typeof entry.meta["channel"] === "string" ? entry.meta["channel"] : undefined;

            // To a channel rather than to people: the feed names its kind, never its address.
            if (channel !== undefined) {
                const name = CHANNEL_NAMES[channel] ?? channel;

                return { ...toRun, text: entry.meta["kind"] === "failed" ? <Trans>Hinweis zum Fehlschlag an {name} geschickt</Trans> : <Trans>Benachrichtigung an {name} geschickt</Trans> };
            }

            return {
                ...toRun,
                text:
                    entry.meta["kind"] === "result" ? (
                        <Plural one="Ergebnis der Prüfung an # Person geschickt" other="Ergebnis der Prüfung an # Personen geschickt" value={recipients} />
                    ) : entry.meta["kind"] === "failed" ? (
                        <Plural one="Hinweis zum Fehlschlag an # Person geschickt" other="Hinweis zum Fehlschlag an # Personen geschickt" value={recipients} />
                    ) : (
                        <Plural one="Benachrichtigung an # Person geschickt" other="Benachrichtigung an # Personen geschickt" value={recipients} />
                    ),
            };
        }
        case "alerts.unsubscribed": {
            return { ...toSite, text: <Trans>Eine Person hat die Benachrichtigungen abbestellt</Trans> };
        }
        case "site.created": {
            return { ...toSite, text: <Trans>hat die Website hinzugefügt</Trans> };
        }
        case "site.updated": {
            return { ...toSite, text: <Trans>hat die Einstellungen geändert</Trans> };
        }
        case "site.bfsg_scope_changed": {
            return { ...toSite, text: <Trans>hat die Angabe geändert, ob das BFSG für die Website gilt</Trans> };
        }
        case "site.legal_area_changed": {
            return { ...toSite, text: <Trans>hat die Angabe geändert, welches Recht für die Website gilt</Trans> };
        }
        case "site.eu_target_changed": {
            return { ...toSite, text: <Trans>hat die Angabe geändert, ob die Website Personen in der EU angeboten wird oder deren Verhalten beobachtet</Trans> };
        }
        case "site.paused": {
            return { ...toSite, text: <Trans>hat die Prüfungen pausiert</Trans> };
        }
        case "terms.accepted": {
            return { text: <Trans>hat den neuen Nutzungsbedingungen zugestimmt</Trans> };
        }
        case "terms.declined": {
            return { text: <Trans>hat den neuen Nutzungsbedingungen nicht zugestimmt</Trans> };
        }
        case "check_header.created": {
            return { ...toSite, text: <Trans>hat den Header für die Bot-Abwehr angelegt</Trans> };
        }
        case "check_header.rotated": {
            return { ...toSite, text: <Trans>hat den Header für die Bot-Abwehr neu erzeugt</Trans> };
        }
        case "site.resumed": {
            return { ...toSite, text: <Trans>hat die Prüfungen fortgesetzt</Trans> };
        }
        case "site.removed": {
            return { text: <Trans>hat eine Website entfernt</Trans> };
        }
        case "site.verified": {
            return { ...toSite, text: <Trans>Inhaberschaft bestätigt</Trans> };
        }
        case "site.verification_lost": {
            return { ...toSite, text: <Trans>Nachweis nicht mehr gefunden, Prüfungen pausiert</Trans> };
        }
        case "page.pinned": {
            return { ...toSite, text: <Trans>hat eine Unterseite angeheftet</Trans> };
        }
        case "page.unpinned": {
            return { ...toSite, text: <Trans>hat eine Unterseite gelöst</Trans> };
        }
        case "manual_check.recorded": {
            return { ...toSite, text: <Trans>hat das Ergebnis eines manuellen Tests festgehalten</Trans> };
        }
        case "statement.drafted": {
            return { ...toSite, text: <Trans>hat einen Entwurf der Barrierefreiheits-Informationen erstellt</Trans> };
        }
        case "finding.fixed": {
            return { ...toSite, text: entry.meta["via"] === "mcp" ? <Trans>hat über ein Programm eine Beobachtung als erledigt markiert</Trans> : <Trans>hat eine Beobachtung als erledigt markiert</Trans> };
        }
        case "finding.ignored": {
            return { ...toSite, text: <Trans>ignoriert eine Beobachtung</Trans> };
        }
        case "finding.false-positive": {
            return { ...toSite, text: <Trans>hat eine Beobachtung als Fehlalarm markiert</Trans> };
        }
        case "finding.reopened": {
            return { ...toSite, text: <Trans>hat eine Beobachtung wieder geöffnet</Trans> };
        }
        case "finding.assigned": {
            return { ...toSite, text: <Trans>hat eine Beobachtung zugewiesen</Trans> };
        }
        case "finding.unassigned": {
            return { ...toSite, text: <Trans>hat die Zuweisung einer Beobachtung aufgehoben</Trans> };
        }
        case "member.left": {
            return { href: { to: "/team" }, text: <Trans>Ein Mitglied hat die Organisation verlassen</Trans> };
        }
        case "alert.channel_added": {
            return { href: { to: "/settings/notifications" }, text: <Trans>hat einen Benachrichtigungskanal hinzugefügt</Trans> };
        }
        case "alert.channel_removed": {
            return { href: { to: "/settings/notifications" }, text: <Trans>hat einen Benachrichtigungskanal entfernt</Trans> };
        }
        case "data.exported": {
            return { href: { to: "/settings/data" }, text: <Trans>hat die Daten der Organisation exportiert</Trans> };
        }
        case "api.key_created": {
            return { href: { to: "/settings/tokens" }, text: <Trans>hat einen API-Schlüssel erstellt</Trans> };
        }
        case "api.key_revoked": {
            return { href: { to: "/settings/tokens" }, text: <Trans>hat einen API-Schlüssel widerrufen</Trans> };
        }
        case "mcp.token_created": {
            return { href: { to: "/settings/tokens" }, text: <Trans>hat einen Zugang für ein Programm erstellt</Trans> };
        }
        case "mcp.token_revoked": {
            return { href: { to: "/settings/tokens" }, text: <Trans>hat einen Zugang für ein Programm widerrufen</Trans> };
        }
        case "mcp.tokens_dropped": {
            return {
                href: { to: "/settings/tokens" },
                text: <Plural one="# Zugang für ein Programm gelöscht, weil die Mitgliedschaft sich geändert hat" other="# Zugänge für Programme gelöscht, weil die Mitgliedschaft sich geändert hat" value={number(entry.meta["count"])} />,
            };
        }
        case "plan.changed": {
            return { href: { to: "/settings/billing" }, text: <Trans>Tarif geändert</Trans> };
        }
        case "report.mailed": {
            return { ...toSite, text: <Plural one="Monatsbericht an # Person geschickt" other="Monatsbericht an # Personen geschickt" value={number(entry.meta["recipients"])} /> };
        }
        case "report.unsubscribed": {
            return { ...toSite, text: <Trans>Eine Person hat den Monatsbericht abbestellt</Trans> };
        }
        case "report.branding_changed": {
            return { href: { to: "/settings/report" }, text: <Trans>hat Name oder Logo auf den Berichten geändert</Trans> };
        }
        case "plan.trial_started": {
            return { href: { to: "/settings/billing" }, text: <Trans>Der Pro-Test hat begonnen</Trans> };
        }
        case "plan.trial_ended": {
            return { href: { to: "/settings/billing" }, text: <Trans>Der Pro-Test ist beendet</Trans> };
        }
        case "plan.trial_extended": {
            return { href: { to: "/settings/billing" }, text: <Trans>Der Pro-Test wurde verlängert</Trans> };
        }
        case "referral.signup": {
            return { href: { to: "/settings/referrals" }, text: <Trans>Eine Organisation hat sich über deinen Link angemeldet</Trans> };
        }
        case "referral.commission": {
            return { href: { to: "/settings/referrals" }, text: <Trans>Provision gebucht</Trans> };
        }
        case "referral.paid": {
            return { href: { to: "/settings/referrals" }, text: <Trans>Provision ausgezahlt</Trans> };
        }
        case "payment.failed": {
            return { href: { to: "/settings/billing" }, text: <Trans>Zahlung fehlgeschlagen</Trans> };
        }
        case "support.impersonation_started": {
            return { href: { to: "/team" }, text: <Trans>Der Support hat sich als Mitglied angemeldet</Trans> };
        }
        case "support.impersonation_stopped": {
            return { href: { to: "/team" }, text: <Trans>Der Support hat die Anmeldung beendet</Trans> };
        }
        case "client.invited": {
            return { href: toClient, text: <Trans>hat einen Ansprechpartner eingeladen</Trans> };
        }
        case "client.contact_added": {
            return { href: toClient, text: <Trans>hat einen bestehenden Ansprechpartner hinzugefügt</Trans> };
        }
        case "client.contact_ended": {
            return { href: toClient, text: <Trans>hat einem Ansprechpartner den Zugang beendet</Trans> };
        }
        case "client.joined": {
            return { href: toClient, text: <Trans>Ein Ansprechpartner hat die Einladung angenommen</Trans> };
        }
        case "client.deleted": {
            return { href: { to: "/clients" }, text: <Trans>hat einen Kunden gelöscht</Trans> };
        }
        case "client.caps_changed": {
            return { href: { to: "/clients" }, text: <Trans>Die Obergrenze für Ansprechpartner wurde geändert</Trans> };
        }
        case "client.removed": {
            return { href: { to: "/clients" }, text: <Trans>Ein Ansprechpartner hat keinen Zugang mehr</Trans> };
        }
        default: {
            return { text: entry.action };
        }
    }
};
