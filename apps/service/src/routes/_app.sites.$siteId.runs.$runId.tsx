import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useAction, useLunora, useQuery } from "@lunora/react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";

import { api } from "../../lunora/_generated/api";
import { can } from "../../lunora/lib/permissions";
import { summarize } from "../../lunora/lib/manual-checks";
import { readReport } from "../../lunora/lib/report";
import { A11yRunLine } from "~/components/app/a11y-coverage";
import { useMe, type Shard } from "~/components/app/me-context";
import { useOrgData } from "~/components/app/org-data";
import { Loading, Missing } from "~/components/app/missing";
import { ChangeList } from "~/components/app/page-changes";
import { PageHead } from "~/components/app/page-head";
import { ShareLink } from "~/components/app/share-link";
import { ReportView } from "~/components/report/report-view";
import type { FindingStatus } from "../../lunora/lib/finding-status";
import { AssigneeSelect } from "~/components/app/assignee-select";
import { IssueMenu } from "~/components/app/issue-menu";
import { StatusSelect } from "~/components/app/observations";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "~/components/ui/dropdown-menu";
import { Button } from "~/components/ui/button";
import { usePostHog } from "~/hooks/use-posthog";
import { useCopied } from "~/lib/clipboard";
import { downloadText } from "~/lib/download";
import { errorMessage } from "~/lib/errors";
import { checkedAt, lastSeenOn, pagesRead, reportTitle } from "~/lib/intl/messages";
import { formatWhen } from "~/lib/site-row";
import { findingElementId } from "~/lib/finding-id";
import { asRunId, asSiteId } from "~/lib/ids";

export const Route = createFileRoute("/_app/sites/$siteId/runs/$runId")({
    component: RunPage,
});

const download = (filename: string, json: string): void => downloadText(filename, json, "application/json");

/** Severities a person decides about; questions and notes carry no status. */
const SEVERITIES: Readonly<Record<string, true>> = { high: true, low: true, medium: true };

// react-doctor-disable-next-line react-doctor/no-high-complexity-react-function -- a page whose branches are the plain states of one run
function RunPage() {
    const { runId, siteId } = Route.useParams();
    const { organizationId, orgRole } = useMe();
    const { i18n } = useLingui();
    const shard = { shardKey: organizationId };
    const siteName = useOrgData().sites.find((entry) => String(entry.site._id) === siteId)?.site.name;
    const [missing, setMissing] = useState(false);
    const data = useQuery(api.runs.get, { runId: asRunId(runId) }, { ...shard, onError: () => setMissing(true) });
    const [failure, setFailure] = useState<string>();
    const [shareUrl, setShareUrl] = useState<string>();
    const [copied, copy, clearCopied] = useCopied();
    const client = useLunora();
    const { call: share, pending } = useAction(api.sharing.share);
    const { capture } = usePostHog();
    const states = useQuery(api.findings.list, { siteId: asSiteId(siteId) }, { ...shard, onError: () => undefined });
    const branding = useQuery(api.branding.get, {}, { ...shard, onError: () => undefined })?.branding;
    const manualChecks = useQuery(api.manual_checks.list, { siteId: asSiteId(siteId) }, { ...shard, onError: () => undefined });
    const kept = useQuery(api.runs.list, { siteId: siteId as never }, { ...shard, onError: () => undefined });

    // A run of another site under this site's address is as missing as one that does not exist.
    if (data === undefined || String(data.run.siteId) !== siteId) {
        return missing || data !== undefined ? <Missing kind="run" /> : <Loading />;
    }

    const report = data.report ? readReport(data.report) : undefined;
    const statusOf = new Map((states ?? []).map((row) => [row.anchor, row.status as FindingStatus]));
    const assigneeOf = new Map((states ?? []).map((row) => [row.anchor, row.assigneeId ?? null]));
    const verifiedAtOf = new Map((states ?? []).map((row) => [row.anchor, row.verifiedAt ?? null]));

    // One read when the person asks: nothing stays subscribed, and a failed read leaves the next click working.
    const exportRun = async (kind: "csv" | "json"): Promise<void> => {
        setFailure(undefined);

        try {
            if (kind === "json") {
                const file = await client.query(api.runs.exportReport, { runId: asRunId(runId) }, shard);

                download(file.filename, file.json);
            } else {
                const file = await client.query(api.runs.exportCsv, { runId: asRunId(runId) }, shard);

                downloadText(file.filename, file.csv, "text/csv;charset=utf-8");
            }
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    const downloadEvidence = async (): Promise<void> => {
        setFailure(undefined);

        try {
            const response = await fetch(`/report-evidence/${runId}`);

            if (!response.ok) {
                const body = (await response.json().catch(() => ({}))) as { error?: unknown };
                const code = body.error === "plan_limit" ? "PLAN_LIMIT" : body.error === "forbidden" ? "FORBIDDEN" : "NOT_FOUND";

                throw Object.assign(new Error(code), { code });
            }

            const blob = await response.blob();
            const filename = /filename="([^"]+)"/u.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? `evidence-${runId}.zip`;
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");

            link.download = filename;
            link.href = url;
            link.click();
            URL.revokeObjectURL(url);
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    const createLink = async (): Promise<void> => {
        setFailure(undefined);
        clearCopied();

        try {
            const { url } = await share({ days: 14, runId: asRunId(runId) }, shard);

            setShareUrl(url);
            capture("run_shared");
            // The click that asked for the link also copies it; the button below is for the browser that refuses and for a second time.
            await copy(url);
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    return (
        <>
            <PageHead
                action={
                    <div className="flex flex-wrap items-center gap-3 print:hidden">
                        <Link className="text-link underline underline-offset-[0.2em]" params={{ siteId }} to="/sites/$siteId">
                            <Trans>Zur Website</Trans>
                        </Link>
                        <DropdownMenu>
                            <DropdownMenuTrigger render={<Button variant="outline" />}>
                                <Trans>Teilen</Trans>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-auto min-w-56">
                                <DropdownMenuItem className="min-h-11 px-3" onClick={() => window.print()}>
                                    <Trans>Drucken oder als PDF speichern</Trans>
                                </DropdownMenuItem>
                                {can(orgRole, "runs.export") ? (
                                    <DropdownMenuItem
                                        className="min-h-11 px-3"
                                        onClick={() => void exportRun("json")}
                                    >
                                        <Trans>JSON herunterladen</Trans>
                                    </DropdownMenuItem>
                                ) : undefined}
                                {can(orgRole, "runs.export") ? (
                                    <DropdownMenuItem
                                        className="min-h-11 px-3"
                                        onClick={() => void exportRun("csv")}
                                    >
                                        <Trans>CSV herunterladen</Trans>
                                    </DropdownMenuItem>
                                ) : undefined}
                                {can(orgRole, "runs.export") ? (
                                    <DropdownMenuItem className="min-h-11 px-3" onClick={() => void downloadEvidence()}>
                                        <Trans>Nachweispaket (ZIP) herunterladen</Trans>
                                    </DropdownMenuItem>
                                ) : undefined}
                                {can(orgRole, "runs.share") ? (
                                    <DropdownMenuItem className="min-h-11 px-3" disabled={pending} onClick={() => void createLink()}>
                                        <Trans>Link zum Teilen erzeugen</Trans>
                                    </DropdownMenuItem>
                                ) : undefined}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                }
                subtitle={checkedAt(i18n, formatWhen(data.run.startedAt, i18n))}
                title={reportTitle(i18n, siteName)}
            />
            {failure ? (
                <p className="mb-4 font-semibold text-destructive" role="alert">
                    {failure}
                </p>
            ) : undefined}
            {shareUrl ? <ShareLink copied={copied} onCopy={() => void copy(shareUrl)} url={shareUrl} /> : undefined}
            {data.run.pages ? <p className="mb-4 text-body-sm text-muted-foreground">{pagesRead(i18n, data.run.pages.read, data.run.pages.known)}</p> : undefined}
            <A11yRunLine scanned={data.run.a11yScanned} />
            {data.run.diff?.noLongerApplies?.length ? (
                <p className="mb-4 text-body-sm text-muted-foreground">
                    <Plural one="# Beobachtung gilt für den Rechtsraum dieser Website nicht mehr" other="# Beobachtungen gelten für den Rechtsraum dieser Website nicht mehr" value={data.run.diff.noLongerApplies.length} />
                </p>
            ) : undefined}
            {report ? (
                <ReportView
                    branding={branding}
                    manual={manualChecks === undefined ? undefined : summarize(manualChecks.entries, manualChecks.now)}
                    report={report}
                    settingsHref={can(orgRole, "logins.manage") ? `/sites/${siteId}?tab=settings` : undefined}
                    shotUrl={(id) => `/report-shots/${encodeURIComponent(String(runId))}/${id}`}
                    siteName={siteName ?? report.site ?? ""}
                    triage={(finding, anchor) =>
                        finding.severity in SEVERITIES ? (
                            <div className="flex flex-wrap items-start gap-2">
                                <AssigneeSelect anchor={anchor} assigneeId={assigneeOf.get(anchor) ?? null} canTriage={can(orgRole, "findings.triage")} shard={shard} siteId={siteId} title={finding.title} />
                                <StatusSelect anchor={anchor} canTriage={can(orgRole, "findings.triage")} shard={shard} siteId={siteId} status={statusOf.get(anchor) ?? "open"} title={finding.title} verifiedAt={verifiedAtOf.get(anchor)} />
                                <IssueMenu anchor={anchor} finding={finding} runId={runId} siteId={siteId} title={finding.title} />
                            </div>
                        ) : undefined
                    }
                />
            ) : (
                <Empty state={data.run.state} />
            )}
            <CarriedFindings
                canTriage={can(orgRole, "findings.triage")}
                kept={new Set((kept ?? []).map((run) => String(run._id)))}
                findings={data.run.findings.filter((finding) => finding.lastSeenRunId !== undefined && finding.severity in SEVERITIES)}
                shard={shard}
                siteId={siteId}
                statusOf={statusOf}
                verifiedAtOf={verifiedAtOf}
            />
            <RunChanges runId={runId} shard={shard} siteId={siteId} />
        </>
    );
}

/** The pages this check found changed, with before and after; nothing when it found none. The tab "Änderungen" holds all of the site's. */
const RunChanges = ({ runId, shard, siteId }: { runId: string; shard: Shard; siteId: string }): ReactNode => {
    const data = useQuery(api.changes.list, { runId: asRunId(runId), siteId: asSiteId(siteId) }, { ...shard, onError: () => undefined });

    if (data === undefined || data.changes.length === 0) {
        return undefined;
    }

    return (
        <section aria-labelledby="run-changes-title" className="mt-10 print:hidden">
            <h2 className="mb-2 font-title text-title font-semibold" id="run-changes-title">
                <Trans>Geänderte Seiten</Trans>
            </h2>
            <p className="mb-4 max-w-prose text-body-sm text-muted-foreground">
                <Trans>Das hat diese Prüfung gegenüber den Prüfungen davor anders gefunden. Das sind keine Beobachtungen der Regeln.</Trans>
            </p>
            <ChangeList runId={runId} shard={shard} siteId={siteId} />
            <p className="mt-4">
                <Link className="text-link underline underline-offset-[0.2em]" params={{ siteId }} to="/sites/$siteId/changes">
                    <Trans>Alle Änderungen dieser Website</Trans>
                </Link>
            </p>
        </section>
    );
};

interface CarriedProps {
    canTriage: boolean;
    /** The checks still kept: a carried finding links to the one that saw it only when it is among them. */
    kept: ReadonlySet<string>;
    findings: ReadonlyArray<{ key: string; lastSeenAt?: number | undefined; lastSeenRunId?: string | undefined; page?: string | undefined; severity: string; title: string }>;
    shard: Shard;
    siteId: string;
    statusOf: ReadonlyMap<string, FindingStatus>;
    verifiedAtOf: ReadonlyMap<string, number | null>;
}

/** Findings of pages this check did not read, kept as they were when a check last read the page, each with that check. */
const CarriedFindings = ({ canTriage, findings, kept, shard, siteId, statusOf, verifiedAtOf }: CarriedProps): ReactNode => {
    const { i18n } = useLingui();

    if (findings.length === 0) {
        return undefined;
    }

    return (
        <section aria-labelledby="carried-title" className="mt-10 print:hidden">
            <h2 className="mb-2 font-title text-title font-semibold" id="carried-title">
                <Trans>Beobachtungen von Seiten, die diesmal nicht gelesen wurden</Trans>
            </h2>
            <p className="mb-4 max-w-prose text-body-sm text-muted-foreground">
                <Trans>Sie gelten, wie sie beim letzten Lesen der Seite waren. Eine spätere Prüfung, die die Seite wieder liest, bestätigt oder schließt sie.</Trans>
            </p>
            <ul className="divide-y rounded-md border">
                {findings.map((finding) => (
                    <li className="grid gap-2 px-4 py-3 @min-[40rem]:grid-cols-[minmax(0,1fr)_auto] @min-[40rem]:items-start" key={finding.key}>
                        <div className="grid min-w-0 gap-1">
                            <p className="font-semibold">{finding.title}</p>
                            <p className="text-caption text-muted-foreground [overflow-wrap:anywhere]">
                                {finding.page ?? ""}
                                {finding.lastSeenAt !== undefined ? (
                                    <>
                                        {finding.page ? " · " : ""}
                                        {finding.lastSeenRunId && kept.has(String(finding.lastSeenRunId)) ? (
                                            <Link className="text-link underline underline-offset-[0.2em]" hash={findingElementId(finding.key)} params={{ runId: String(finding.lastSeenRunId), siteId }} to="/sites/$siteId/runs/$runId">
                                                {lastSeenOn(i18n, formatWhen(finding.lastSeenAt, i18n))}
                                            </Link>
                                        ) : (
                                            lastSeenOn(i18n, formatWhen(finding.lastSeenAt, i18n))
                                        )}
                                    </>
                                ) : undefined}
                            </p>
                        </div>
                        <StatusSelect anchor={finding.key} canTriage={canTriage} shard={shard} siteId={siteId} status={statusOf.get(finding.key) ?? "open"} title={finding.title} verifiedAt={verifiedAtOf.get(finding.key)} />
                    </li>
                ))}
            </ul>
        </section>
    );
};

const Empty = ({ state }: { state: string }): ReactNode => (
    <p className="text-muted-foreground">{state === "running" ? <Trans>Die Prüfung läuft noch.</Trans> : <Trans>Zu dieser Prüfung gibt es keinen Bericht.</Trans>}</p>
);
