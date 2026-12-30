import type { I18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useLunora, useMutation, useQuery } from "@lunora/react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { api } from "../../lunora/_generated/api";
import { can } from "../../lunora/lib/permissions";
import { isOurFailure } from "../../lunora/lib/run-failure";
import { hasOlderRuns, historyOf, mergeRuns, moreRuns, olderThan, RUNS_PAGE, runsToFetch } from "../../lunora/lib/run-history";
import { PageLink } from "~/components/pages/page-link";
import { A11yCoverageLine } from "~/components/app/a11y-coverage";
import { describedBy } from "~/components/app/described-by";
import { Field } from "~/components/app/field";
import { useMe, type Shard } from "~/components/app/me-context";
import { Loading, Missing } from "~/components/app/missing";
import { Observations } from "~/components/app/observations";
import { ProofStep } from "~/components/app/proof-step";
import { SettingsAnchors, SettingsGroup, SettingsPanel } from "~/components/app/settings-group";
import { READ_ONLY_SECTION, ReadOnlySettings, SITE_SETTINGS_SECTIONS, SiteSettingsForm } from "~/components/app/site-settings-form";
import { SiteCheckHeader } from "~/components/app/site-check-header";
import { SiteLogin } from "~/components/app/site-login";
import { SitePages } from "~/components/app/site-pages";
import { SiteStatus } from "~/components/app/site-status";
import { SiteHead } from "~/components/app/site-tabs";
import { buttonVariants } from "~/components/ui/button-variants";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "~/components/ui/alert-dialog";
import { Badge } from "~/components/ui/badge";
import { Spinner } from "~/components/ui/spinner";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { usePostHog } from "~/hooks/use-posthog";
import { errorMessage } from "~/lib/errors";
import { SiteClientLine } from "~/components/app/site-client-line";
import { formatWhen } from "~/lib/site-row";
import { asSiteId } from "~/lib/ids";
import type { Site, SiteDetail } from "~/lib/site-detail";

type Tab = "settings" | "uebersicht";

export const Route = createFileRoute("/_app/sites/$siteId/")({
    component: SitePage,
    // The open tab is in the address, so a link or the back button lands on the same one.
    validateSearch: (search: Record<string, unknown>): { tab?: Tab } => (search["tab"] === "settings" ? { tab: "settings" } : {}),
});

const Section = ({ children, id, title }: { children: ReactNode; id: string; title: string }): ReactNode => (
    <Card aria-labelledby={id} role="region">
        <CardHeader>
            <CardTitle className="font-title text-title font-semibold" id={id}>
                {title}
            </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">{children}</CardContent>
    </Card>
);

const Failure = ({ message }: { message: string | undefined }): ReactNode =>
    message ? (
        <p className="font-semibold text-destructive" role="alert">
            {message}
        </p>
    ) : undefined;

// react-doctor-disable-next-line react-doctor/no-high-complexity-react-function -- a page whose branches are the plain states of one site
function SitePage() {
    const { siteId } = Route.useParams();
    const { tab = "uebersicht" } = Route.useSearch();
    const { i18n, t } = useLingui();
    const { organizationId, orgRole } = useMe();
    const shard = { shardKey: organizationId };
    const [missing, setMissing] = useState(false);
    const data = useQuery(api.sites.get, { siteId: asSiteId(siteId) }, { ...shard, onError: () => setMissing(true) });
    const { more: olderRuns, onMore: showOlderRuns, runs } = useRunHistory(asSiteId(siteId), shard);
    // The check this person started from here: the page tells them if it fails, which the button (hidden while the check runs) cannot.
    const [startedRunId, setStartedRunId] = useState<string>();

    if (data === undefined) {
        return missing ? <Missing kind="site" /> : <Loading />;
    }

    const { legalAreaEnabled, legalAreaRules, pages, planLimits, site } = data;
    const canManage = can(orgRole, "sites.update");
    const running = runs?.some((run) => run.state === "running") ?? false;
    const latest = runs?.find((run) => run.state === "complete" || run.state === "partial");
    const verified = site.verification.state === "verified";

    return (
        <>
            <CheckFailedDialog failed={runs?.find((run) => String(run._id) === startedRunId && run.state === "failed")} onClose={() => setStartedRunId(undefined)} shard={shard} />
            <SiteHead current={tab} joined={tab === "settings"} legalAreaEnabled={legalAreaEnabled} site={site} siteId={siteId}>
                {tab === "settings" ? (
                    // One column of parts, each with a title and a line of words: the form (website, check, alerts, issues), then the pages with their login, the clients and the removal.
                    <>
                        <SettingsAnchors
                            items={[
                                ...(canManage
                                    ? SITE_SETTINGS_SECTIONS.map((section) => ({ id: section.id, label: i18n._(section.title) }))
                                    : [{ id: READ_ONLY_SECTION.id, label: i18n._(READ_ONLY_SECTION.title) }]),
                                { id: "set-pages", label: t`Seiten` },
                                ...(verified && can(orgRole, "checkHeader.manage") ? [{ id: "set-check-header", label: t`Bot-Abwehr` }] : []),
                                ...(can(orgRole, "clients.manage") ? [{ id: "set-clients", label: t`Kunde` }] : []),
                                ...(can(orgRole, "sites.pause") ? [{ id: "set-danger", label: t`Entfernen` }] : []),
                            ]}
                            label={t`Teile der Einstellungen`}
                        />
                        <div className="grid gap-12 pt-8">
                            {/* A pending or lost proof is told on the overview; this is only for a verified website whose proof was not found last time. */}
                            {verified && site.verification.failure ? <Verification site={site} /> : undefined}
                            {canManage ? <SiteSettingsForm legalAreaEnabled={legalAreaEnabled} legalAreaRules={legalAreaRules} limits={planLimits} shard={shard} site={site} /> : <ReadOnlySettings legalAreaEnabled={legalAreaEnabled} legalAreaRules={legalAreaRules} site={site} />}
                            <SettingsGroup description={t`Welche Unterseiten immer geprüft werden, welche die Prüfung kennt und womit sie sich hinter einem Login anmeldet.`} id="set-pages" title={t`Seiten`}>
                                <Pages canManage={can(orgRole, "pages.manage")} limit={planLimits.pinnedPagesPerSite} pages={pages} shard={shard} siteId={siteId} />
                                <SitePages canManage={can(orgRole, "pages.manage")} origin={site.address} pinned={pages.map((page) => page.path)} pinnedLimit={planLimits.pinnedPagesPerSite} shard={shard} siteId={siteId} />
                                <SiteLogin canManage={can(orgRole, "logins.manage")} shard={shard} siteId={siteId} />
                            </SettingsGroup>
                            {verified && can(orgRole, "checkHeader.manage") ? (
                                <SettingsGroup description={t`Ein geheimer Header, mit dem deine Bot-Abwehr die Prüfung dieser Website erkennt.`} id="set-check-header" title={t`Bot-Abwehr`}>
                                    <SiteCheckHeader canManage key={siteId} shard={shard} siteId={siteId} verified />
                                </SettingsGroup>
                            ) : undefined}
                            {can(orgRole, "clients.manage") ? (
                                <SettingsGroup description={t`Wer die Berichte dieser Website als Kunde sieht, steht auf der Seite des Kunden.`} id="set-clients" title={t`Kunde`}>
                                    <SiteClientLine clientId={site.clientId ?? undefined} name={site.clientName ?? undefined} />
                                </SettingsGroup>
                            ) : undefined}
                            {can(orgRole, "sites.pause") ? (
                                <SettingsGroup description={t`Die Prüfungen anhalten oder die Website mit allen Prüfungen löschen.`} id="set-danger" title={t`Pausieren und entfernen`}>
                                    <PauseAndRemove shard={shard} site={site} />
                                </SettingsGroup>
                            ) : undefined}
                        </div>
                    </>
                ) : (
                    <div className="grid gap-8">
                        <SiteStatus
                            // The one thing to do about the state it tells: resume a paused website, otherwise check now (with the allowance beside it).
                            action={
                                site.paused
                                    ? verified && can(orgRole, "sites.pause")
                                        ? <Resume shard={shard} site={site} />
                                        : undefined
                                    : verified && can(orgRole, "runs.start")
                                      ? <StartCheck onStarted={setStartedRunId} running={running} shard={shard} site={site} />
                                      : undefined
                            }
                            running={running}
                            siteId={siteId}
                            state={{
                                // A check is named by when it started everywhere (history, report), so the status line uses that time too.
                                lastRun: site.lastRun
                                    ? { ...site.lastRun, at: runs?.find((run) => run._id === site.lastRun?.runId)?.startedAt ?? site.lastRun.at, runId: String(site.lastRun.runId) }
                                    : undefined,
                                nextRunAt: site.nextRunAt,
                                pauseReason: site.pauseReason,
                                paused: site.paused,
                                verification: site.verification.state,
                            }}
                        />
                        <A11yCoverageLine coverage={data.a11yCoverage} lastRunScanned={latest?.a11yScanned} />
                        {verified ? undefined : <ProofStep canManage={can(orgRole, "verification.check")} shard={shard} site={site} />}
                        {latest ? (
                            <section aria-labelledby="obs-h" className="grid gap-4">
                                <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                                    <h2 className="font-title text-title font-semibold" id="obs-h">
                                        <Trans>Beobachtungen</Trans>
                                    </h2>
                                    <Link className={buttonVariants({ size: "sm", variant: "outline" })} params={{ runId: latest._id, siteId }} to="/sites/$siteId/runs/$runId">
                                        <Trans>Ganzer Bericht</Trans>
                                        <ArrowRightIcon aria-hidden="true" />
                                    </Link>
                                </div>
                                <Observations
                                    canTriage={can(orgRole, "findings.triage")}
                                    fresh={new Set(latest.diff?.new ?? [])}
                                    runId={latest._id}
                                    runIds={new Set((runs ?? []).map((run) => String(run._id)))}
                                    shard={shard}
                                    siteId={siteId}
                                />
                            </section>
                        ) : undefined}
                        {verified || (runs?.length ?? 0) > 0 ? <History more={olderRuns} onMore={showOlderRuns} runs={runs} siteId={site._id} /> : undefined}
                    </div>
                )}
            </SiteHead>
        </>
    );
}

/** The status line's action: check now, with the monthly allowance or the reason it is not possible right beside it. */
const StartCheck = ({ onStarted, running, shard, site }: { onStarted: (runId: string) => void; running: boolean; shard: Shard; site: Site }): ReactNode => {
    const { i18n } = useLingui();
    const budget = useQuery(api.runs.budget, {}, shard);
    const { mutate: start, pending } = useMutation(api.runs.start);
    const { capture } = usePostHog();
    const [failure, setFailure] = useState<string>();
    const left = budget ? budget.limit - budget.used : undefined;
    const hint = runHint(true, running, left, budget?.limit, i18n);
    const hasLegalLinks = site.legalPageUrls?.imprint !== undefined || site.legalPageUrls?.privacy !== undefined;

    const run = async (): Promise<void> => {
        setFailure(undefined);

        try {
            onStarted(String(await start({ siteId: site._id }, shard)));
            capture("run_started");
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    return (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 @min-[40rem]:ml-auto">
            <span className="text-caption text-muted-foreground" id="start-hint">
                {failure ?? hint}
            </span>
            <Button aria-describedby="start-hint" disabled={pending || running || (left !== undefined && left <= 0)} onClick={() => void run()}>
                {running ? (
                    <>
                        <Spinner />
                        <Trans>Prüfung läuft …</Trans>
                    </>
                ) : hasLegalLinks === true ? (
                    <Trans>Mit diesem Link neu prüfen</Trans>
                ) : (
                    <Trans>Jetzt prüfen</Trans>
                )}
            </Button>
        </div>
    );
};

/** The popup for a check the person started that then failed: why, and that it did not use up one of the month's checks on request. */
const CheckFailedDialog = ({ failed, onClose, shard }: { failed: RunEntry | undefined; onClose: () => void; shard: Shard }): ReactNode => {
    const { i18n } = useLingui();
    const budget = useQuery(api.runs.budget, {}, shard);
    const reason = failureLabel(failed?.error ?? undefined);

    return (
        <AlertDialog onOpenChange={(open) => (open ? undefined : onClose())} open={failed !== undefined}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        <Trans>Die Prüfung ist fehlgeschlagen</Trans>
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        {reason ? <>{i18n._(reason)} </> : undefined}
                        {isOurFailure(failed?.error) ? <Trans>Sie wurde nicht von deinen Prüfungen auf Abruf abgezogen.</Trans> : <Trans>Sie zählt zu deinen Prüfungen auf Abruf.</Trans>}
                        {budget ? (
                            <>
                                {" "}
                                <Trans>
                                    Noch {budget.limit - budget.used} von {budget.limit} in diesem Monat.
                                </Trans>
                            </>
                        ) : undefined}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogAction onClick={onClose}>
                        <Trans>Schließen</Trans>
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
};

/** A paused website's one action, in its status line. */
const Resume = ({ shard, site }: { shard: Shard; site: Site }): ReactNode => {
    const { i18n } = useLingui();
    const { mutate: setPaused, pending } = useMutation(api.sites.setPaused);
    const [failure, setFailure] = useState<string>();

    return (
        <div className="grid gap-1">
            <Button
                disabled={pending}
                onClick={() =>
                    void setPaused({ paused: false, siteId: site._id }, shard).catch((error: unknown) => {
                        setFailure(errorMessage(error, i18n));
                    })
                }
            >
                <Trans>Prüfungen fortsetzen</Trans>
            </Button>
            <Failure message={failure} />
        </div>
    );
};

type RunEntry = NonNullable<ReturnType<typeof useRunList>>[number];

/** A verified website's proof, in its settings: how it was proven and that it is looked at weekly. */
const Verification = ({ site }: { site: Site }): ReactNode => {
    const { i18n, t } = useLingui();

    return (
        <Section id="verify-h" title={t`Nachweis`}>
            <p>
                {site.verification.method ? (
                    <Trans>Die Domain ist bestätigt ({i18n._(METHOD_LABEL[site.verification.method])}). Wir prüfen den Nachweis einmal pro Woche.</Trans>
                ) : (
                    <Trans>Die Domain ist bestätigt. Wir prüfen den Nachweis einmal pro Woche.</Trans>
                )}
                {site.verification.failure ? <> <Trans>Beim letzten Mal war er nicht zu finden; wir sehen morgen noch einmal nach.</Trans></> : undefined}
            </p>
        </Section>
    );
};

const METHOD_LABEL = { dns: msg`per DNS-Eintrag`, file: msg`per Datei`, meta: msg`per Meta-Tag` } as const;

const STATE_LABEL = { complete: msg`vollständig geprüft`, failed: msg`fehlgeschlagen`, partial: msg`teilweise geprüft`, running: msg`läuft` } as const;

const FAILURE_LABEL = {
    engine_bad_response: msg`Die Prüfung hat eine unbrauchbare Antwort geliefert.`,
    engine_refused: msg`Die Adresse wurde von der Prüfung nicht angenommen.`,
    engine_timeout: msg`Die Prüfung ist nicht fertig geworden.`,
    engine_unavailable: msg`Die Prüfung war nicht erreichbar. Es wird beim nächsten Termin erneut versucht.`,
    engine_unconfigured: msg`Die Prüfung ist noch nicht eingerichtet.`,
    site_unreachable: msg`Die Website hat nicht geantwortet. Es wird beim nächsten Termin erneut versucht.`,
    timeout: msg`Die Prüfung ist nicht fertig geworden.`,
} as const;

const failureLabel = (code: string | undefined): (typeof FAILURE_LABEL)[keyof typeof FAILURE_LABEL] | undefined => (code !== undefined && Object.hasOwn(FAILURE_LABEL, code) ? FAILURE_LABEL[code as keyof typeof FAILURE_LABEL] : undefined);

const useRunList = (siteId: Site["_id"], shard: Shard, limit: number) => useQuery(api.runs.list, { limit, siteId }, { ...shard, onError: () => undefined });

/**
 * The site's newest runs, which stay live, and the older ones behind them: each press of the button reads a page (`RUNS_PAGE`) behind the oldest
 * run shown and keeps what it read, until the plan's whole history is on the page. The live part keeps one fixed size, and a press first takes
 * in what it shows, so a run that finishes while the page is open pushes the oldest live one down into the kept part instead of out of the page.
 * The last answer stays on screen while the next one loads, so the history does not blink away.
 */
const useRunHistory = (siteId: Site["_id"], shard: Shard): { more: boolean; onMore: () => void; runs: RunEntry[] | undefined } => {
    const client = useLunora();
    const [older, setOlder] = useState<{ done: boolean; runs: RunEntry[]; siteId: string }>({ done: false, runs: [], siteId });
    const busy = useRef(false);
    const fetched = useRunList(siteId, shard, runsToFetch(RUNS_PAGE));
    const last = useRef<{ runs: RunEntry[]; siteId: string }>(undefined);

    if (fetched !== undefined) {
        last.current = { runs: fetched, siteId };
    }

    const live = fetched ?? (last.current?.siteId === siteId ? last.current.runs : undefined);
    const kept = older.siteId === siteId ? older : { done: false, runs: [] as RunEntry[], siteId };
    const runs = live === undefined ? undefined : historyOf(live, kept.runs);

    const onMore = (): void => {
        const before = runs === undefined ? undefined : olderThan(runs);

        if (before === undefined || busy.current) {
            return;
        }

        busy.current = true;
        client
            .query(api.runs.list, { before, limit: runsToFetch(RUNS_PAGE), siteId }, shard)
            .then((page) => setOlder({ done: !hasOlderRuns(page.length, RUNS_PAGE), runs: historyOf(runs ?? [], mergeRuns(kept.runs, page.slice(0, RUNS_PAGE))), siteId }))
            // A page that could not be read leaves the button in place: pressing it again asks again.
            .catch(() => undefined)
            .finally(() => {
                busy.current = false;
            });
    };

    return { more: live !== undefined && moreRuns(live.length, kept.runs.length, kept.done), onMore, runs };
};

const RunRow = ({ entry, siteId }: { entry: RunEntry; siteId: Site["_id"] }): ReactNode => {
    const { i18n } = useLingui();

    return (
    <li className="grid gap-1 px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
            {entry.state === "running" || entry.state === "failed" ? (
                <span className="font-semibold">{formatWhen(entry.startedAt, i18n)}</span>
            ) : (
                <Link className="font-semibold text-link underline underline-offset-[0.2em]" params={{ runId: entry._id, siteId }} to="/sites/$siteId/runs/$runId">
                    {formatWhen(entry.startedAt, i18n)}
                </Link>
            )}
            <Badge variant={entry.state === "partial" ? "partial" : "default"}>{i18n._(STATE_LABEL[entry.state])}</Badge>
        </div>
        {entry.state === "failed" ? <p className="text-body-sm text-muted-foreground">{i18n._(failureLabel(entry.error ?? undefined) ?? msg`Die Prüfung ist fehlgeschlagen.`)}</p> : undefined}
        {entry.counts ? (
            <p className="text-body-sm tabular-nums">
                <Trans>
                    {entry.counts.high} hoch · {entry.counts.medium} mittel · {entry.counts.low} niedrig
                </Trans>
                {entry.pagesChecked ? (
                    <span className="text-muted-foreground">
                        {" "}
                        · <Plural one="# Seite gelesen" other="# Seiten gelesen" value={entry.pagesChecked} />
                    </span>
                ) : undefined}
            </p>
        ) : undefined}
        {entry.diff ? (
            <p className="text-body-sm text-muted-foreground">
                {entry.diff.rulesChanged ? (
                    <>
                        <Trans>
                            {entry.diff.new.length} neu, {entry.diff.fixed.length} behoben, {entry.diff.unchanged} unverändert. Das Regelwerk hat sich seit der letzten Prüfung geändert; Unterschiede können daher von den Regeln kommen.
                        </Trans>{" "}
                        <PageLink className="text-link underline underline-offset-[0.2em]" page="ruleset-changes">
                            <Trans>Was sich geändert hat</Trans>
                        </PageLink>
                    </>
                ) : (
                    <Trans>
                        {entry.diff.new.length} neu, {entry.diff.fixed.length} behoben, {entry.diff.unchanged} unverändert
                    </Trans>
                )}
            </p>
        ) : undefined}
        {entry.notTested ? (
            <p className="text-body-sm text-muted-foreground">
                <Plural
                    one="Eine Prüfung konnte nicht durchgeführt werden. Der Bericht nennt den Grund."
                    other="# Prüfungen konnten nicht durchgeführt werden. Der Bericht nennt die Gründe."
                    value={entry.notTested}
                />
            </p>
        ) : undefined}
    </li>
    );
};

const runHint = (verified: boolean, running: boolean, left: number | undefined, limit: number | undefined, i18n: I18n): string => {
    if (!verified) {
        return i18n._(msg`Möglich, sobald der Nachweis bestätigt ist.`);
    }

    if (running) {
        return i18n._(msg`Eine Prüfung läuft gerade.`);
    }

    return left === undefined ? "" : i18n._(msg`Noch ${left} von ${limit ?? 0} Prüfungen auf Abruf in diesem Monat.`);
};

const HISTORY_SHOWN = 5;

/** Earlier checks, newest first: the latest few, the rest on request, and the older ones still, a page at a time, while the plan keeps them. */
const History = ({ more, onMore, runs, siteId }: { more: boolean; onMore: () => void; runs: RunEntry[] | undefined; siteId: Site["_id"] }): ReactNode => {
    const { t } = useLingui();
    const [all, setAll] = useState(false);

    if (runs === undefined) {
        return undefined;
    }

    return (
        <section aria-labelledby="runs-h" className="grid gap-4">
            <h2 className="font-title text-title font-semibold" id="runs-h">
                {t`Verlauf`}
            </h2>
            {runs.length === 0 ? (
                <p className="text-muted-foreground">
                    <Trans>Noch keine Prüfung. Sobald die Inhaberschaft bestätigt ist, beginnt die erste von selbst.</Trans>
                </p>
            ) : (
                <>
                    <ol className="divide-y rounded-md border">
                        {(all ? runs : runs.slice(0, HISTORY_SHOWN)).map((entry) => (
                            <RunRow entry={entry} key={entry._id} siteId={siteId} />
                        ))}
                    </ol>
                    {runs.length > HISTORY_SHOWN ? (
                        <button aria-expanded={all} className="w-fit text-body-sm text-link underline underline-offset-[0.2em]" onClick={() => setAll((value) => !value)} type="button">
                            {all ? <Trans>Weniger zeigen</Trans> : <Plural one="Alle # Prüfungen zeigen" other="Alle # Prüfungen zeigen" value={runs.length} />}
                        </button>
                    ) : undefined}
                    {all && more ? (
                        <button className="w-fit text-body-sm text-link underline underline-offset-[0.2em]" onClick={onMore} type="button">
                            <Trans>Ältere Prüfungen anzeigen</Trans>
                        </button>
                    ) : undefined}
                </>
            )}
        </section>
    );
};

const Pages = ({ canManage, limit, pages, shard, siteId }: { canManage: boolean; limit: number; pages: SiteDetail["pages"]; shard: Shard; siteId: string }): ReactNode => {
    const { i18n, t } = useLingui();
    const { mutate: add, pending } = useMutation(api.sites.addPage);
    const { mutate: remove } = useMutation(api.sites.removePage);
    const [path, setPath] = useState("");
    const [failure, setFailure] = useState<string>();

    const submit = async (event: FormEvent): Promise<void> => {
        event.preventDefault();
        setFailure(undefined);

        try {
            await add({ path, siteId: asSiteId(siteId) }, shard);
            setPath("");
        } catch (error) {
            setFailure(error instanceof Error && /on this site/.test(error.message) ? t`Das ist keine Adresse auf dieser Website.` : errorMessage(error, i18n));
        }
    };

    return (
        <Section id="pages-h" title={t`Angeheftete Unterseiten`}>
            <p className="text-body-sm text-muted-foreground">
                <Trans>Diese Unterseiten werden immer geprüft, zusätzlich zur Auswahl der Prüfung. {pages.length} von {limit}.</Trans>
            </p>
            {pages.length === 0 ? (
                <p className="text-muted-foreground">
                    <Trans>Noch keine.</Trans>
                </p>
            ) : (
                <ul className="divide-y rounded-md border">
                    {pages.map((page) => (
                        <li className="flex items-center justify-between gap-4 px-4 py-2" key={page._id}>
                            <span className="font-mono text-body-sm break-all">{page.path}</span>
                            {canManage ? (
                                <Button onClick={() => void remove({ pageId: page._id }, shard)} size="sm" variant="outline">
                                    <Trans>Entfernen</Trans>
                                    <span className="sr-only">: {page.path}</span>
                                </Button>
                            ) : undefined}
                        </li>
                    ))}
                </ul>
            )}
            {canManage ? (
                <form className="grid gap-3" noValidate onSubmit={(event) => void submit(event)}>
                    <Field error={failure} hint={t`Zum Beispiel /checkout oder die ganze Adresse.`} id="page-path" label={t`Unterseite anheften`}>
                        <div className="flex gap-3">
                            <Input
                                aria-describedby={describedBy("page-path", { error: failure, hint: true })}
                                aria-invalid={failure ? true : undefined}
                                autoCapitalize="none"
                                autoComplete="off"
                                id="page-path"
                                onChange={(event) => setPath(event.target.value)}
                                spellCheck={false}
                                value={path}
                            />
                            <Button disabled={pending || path.trim() === "" || pages.length >= limit} type="submit" variant="outline">
                                <Trans>Anheften</Trans>
                            </Button>
                        </div>
                    </Field>
                </form>
            ) : undefined}
        </Section>
    );
};

const PauseAndRemove = ({ shard, site }: { shard: Shard; site: Site }): ReactNode => {
    const { i18n } = useLingui();
    const { mutate: setPaused, pending } = useMutation(api.sites.setPaused);
    const { mutate: remove } = useMutation(api.sites.remove);
    const navigate = useNavigate();
    const [failure, setFailure] = useState<string>();
    const canResume = site.verification.state === "verified";

    const toggle = async (): Promise<void> => {
        setFailure(undefined);

        try {
            await setPaused({ paused: !site.paused, siteId: site._id }, shard);
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    const confirmRemove = async (): Promise<void> => {
        try {
            await remove({ siteId: site._id }, shard);
            await navigate({ to: "/sites" });
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    return (
        <SettingsPanel className="gap-4 border-destructive/40">
            <div className="flex flex-wrap items-center gap-3">
                {site.paused && !canResume ? (
                    <p className="text-body-sm text-muted-foreground">
                        <Trans>Fortsetzen geht, sobald der Nachweis bestätigt ist.</Trans>
                    </p>
                ) : (
                    <Button disabled={pending} onClick={() => void toggle()} variant="outline">
                        {site.paused ? <Trans>Prüfungen fortsetzen</Trans> : <Trans>Prüfungen pausieren</Trans>}
                    </Button>
                )}
                <AlertDialog>
                    <AlertDialogTrigger render={<Button variant="outline" />}>
                        <Trans>Website entfernen</Trans>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>
                                <Trans>{site.name} entfernen?</Trans>
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                                <Trans>Die Website, ihre angehefteten Unterseiten und alle Prüfungen werden gelöscht. Das lässt sich nicht rückgängig machen.</Trans>
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>
                                <Trans>Abbrechen</Trans>
                            </AlertDialogCancel>
                            <AlertDialogAction onClick={() => void confirmRemove()}>
                                <Trans>Entfernen</Trans>
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            </div>
            <Failure message={failure} />
        </SettingsPanel>
    );
};
