import { Trans, useLingui } from "@lingui/react/macro";
import { useLunora, useQuery } from "@lunora/react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";

import { api } from "../../../lunora/_generated/api";
import type { FindingStatus } from "../../../lunora/lib/finding-status";
import { readReport } from "../../../lunora/lib/report";
import { ClientEnded } from "~/components/app/client-shell";
import { useClientData } from "~/components/app/client-data";
import { SeverityMark } from "~/components/app/marks";
import { NotFoundAgain } from "~/components/app/not-found-again";
import { useMe } from "~/components/app/me-context";
import { ReportView } from "~/components/report/report-view";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { buttonVariants } from "~/components/ui/button-variants";
import { downloadText } from "~/lib/download";
import { errorMessage } from "~/lib/errors";
import { STATUS_LABEL } from "~/lib/finding-status";
import { asRunId, asSiteId } from "~/lib/ids";
import { checkedAt } from "~/lib/intl/messages";
import { SEVERITY, severityWord } from "~/lib/severity-word";
import { formatWhen } from "~/lib/site-row";

/** The check shown is in the address, so a link to an older check can be shared and Back restores it. */
interface ClientSiteSearch {
    run?: string;
}

export const Route = createFileRoute("/_app/client/$siteId")({
    component: ClientSite,
    validateSearch: (search: Record<string, unknown>): ClientSiteSearch => ({ run: typeof search["run"] === "string" && search["run"] !== "" ? search["run"] : undefined }),
});


function ClientSite() {
    const { siteId } = Route.useParams();
    const { run } = Route.useSearch();
    const { organizationId } = useMe();
    const { ended } = useClientData();
    const [missing, setMissing] = useState(false);
    const data = useQuery(api.clients.site, { siteId: asSiteId(siteId) }, { onError: () => setMissing(true), shardKey: organizationId });

    if (ended) {
        return <ClientEnded />;
    }

    if (data === undefined) {
        return missing ? <NotFound /> : <p aria-busy="true"><Trans>Lädt …</Trans></p>;
    }

    const shown = run ?? data.runs[0]?.runId;

    return (
        <>
            <p>
                <Link className="text-link underline underline-offset-[0.2em] [@media(hover:hover)]:hover:text-foreground print:hidden" to="/client">
                    <Trans>Alle Websites</Trans>
                </Link>
            </p>
            <header className="grid gap-1">
                <h1 className="font-display text-[1.75rem] leading-[1.15] font-medium tracking-display text-balance">{data.site.name}</h1>
                <p className="text-body-sm text-muted-foreground [overflow-wrap:anywhere]">{data.site.host}</p>
            </header>
            {shown === undefined ? (
                <p>
                    <Trans>Für diese Website gibt es noch keine Prüfung.</Trans>
                </p>
            ) : (
                <ClientRunReport key={shown} runId={shown} siteId={siteId} siteName={data.site.name} />
            )}
            <History runs={data.runs} selected={shown} siteId={siteId} />
        </>
    );
}

const NotFound = (): ReactNode => (
    <section aria-labelledby="missing-h" className="grid max-w-[65ch] gap-3">
        <h1 className="font-display text-[1.75rem] leading-[1.15] font-medium" id="missing-h">
            <Trans>Website nicht gefunden</Trans>
        </h1>
        <p>
            <Trans>Diese Website gibt es hier nicht, oder sie ist dir nicht freigegeben.</Trans>
        </p>
        <p>
            <Link className={buttonVariants({ variant: "outline" })} to="/client">
                <Trans>Zu deinen Websites</Trans>
            </Link>
        </p>
    </section>
);

/** One check of the site, read only: its report with the status of each finding, and the file to take away. */
const ClientRunReport = ({ runId, siteId, siteName }: { runId: string; siteId: string; siteName: string }): ReactNode => {
    const { organizationId } = useMe();
    const { i18n } = useLingui();
    const shard = { shardKey: organizationId };
    const [missing, setMissing] = useState(false);
    const [failure, setFailure] = useState<string>();
    const client = useLunora();
    const data = useQuery(api.clients.run, { runId: asRunId(runId) }, { ...shard, onError: () => setMissing(true) });
    const states = useQuery(api.clients.findings, { siteId: asSiteId(siteId) }, { ...shard, onError: () => undefined });

    if (data === undefined) {
        return missing ? (
            <p>
                <Trans>Diese Prüfung gibt es nicht mehr. Ältere Prüfungen werden nach einer Frist gelöscht.</Trans>
            </p>
        ) : (
            <p aria-busy="true">
                <Trans>Bericht wird geladen …</Trans>
            </p>
        );
    }

    const report = readReport(data.report);
    const statusOf = new Map((states ?? []).map((row) => [row.anchor, row.status as FindingStatus]));
    const verifiedAtOf = new Map((states ?? []).map((row) => [row.anchor, row.verifiedAt]));

    // One read when the person asks: nothing stays subscribed, and a failed read leaves the next click working.
    const download = async (): Promise<void> => {
        setFailure(undefined);

        try {
            const file = await client.query(api.clients.exportCsv, { runId: asRunId(runId) }, shard);

            downloadText(file.filename, file.csv, "text/csv;charset=utf-8");
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    return (
        <section aria-label={checkedAt(i18n, formatWhen(data.run.at, i18n))} className="grid gap-4">
            <div className="flex flex-wrap items-center gap-3 print:hidden">
                <Button
                    onClick={() => {
                        void download();
                    }}
                    variant="outline"
                >
                    <Trans>Als Tabelle herunterladen (CSV)</Trans>
                </Button>
            </div>
            {failure ? (
                <p role="alert">{failure}</p>
            ) : undefined}
            {report ? (
                <ReportView
                    branding={data.branding}
                    report={report}
                    siteName={siteName}
                    triage={(_finding, anchor) => {
                        const status = statusOf.get(anchor);

                        return status === undefined || status === "open" ? undefined : (
                            <div className="grid justify-items-start gap-1">
                                <Badge variant="outline">{i18n._(STATUS_LABEL[status])}</Badge>
                                <NotFoundAgain status={status} verifiedAt={verifiedAtOf.get(anchor)} />
                            </div>
                        );
                    }}
                />
            ) : (
                <p>
                    <Trans>Dieser Bericht lässt sich nicht lesen.</Trans>
                </p>
            )}
        </section>
    );
};

/** The checks of the site, newest first: the one shown is marked, the others open in place. */
const History = ({ runs, selected, siteId }: { runs: readonly { at: number; counts?: { high: number; low: number; medium: number }; newCount: number; partial: boolean; runId: string; state: string }[]; selected: string | undefined; siteId: string }): ReactNode => {
    const { i18n, t } = useLingui();

    if (runs.length < 2) {
        return undefined;
    }

    return (
        <section aria-labelledby="history-h" className="grid gap-3 print:hidden">
            <h2 className="font-title text-title font-semibold" id="history-h">
                <Trans>Frühere Prüfungen</Trans>
            </h2>
            <ol aria-label={t`Prüfungen dieser Website`} className="divide-y rounded-md border bg-card">
                {runs.map((entry) => (
                    <li key={entry.runId}>
                        <Link
                            aria-current={entry.runId === selected ? "page" : undefined}
                            className="flex min-h-11 flex-wrap items-center gap-x-5 gap-y-1 px-4 py-3 tabular-nums aria-[current=page]:bg-muted [@media(hover:hover)]:hover:bg-muted"
                            params={{ siteId }}
                            search={{ run: entry.runId }}
                            to="/client/$siteId"
                        >
                            <span className="font-semibold">{formatWhen(entry.at, i18n)}</span>
                            {entry.state === "failed" ? (
                                <span className="text-muted-foreground">
                                    <Trans>nicht möglich</Trans>
                                </span>
                            ) : (
                                <>
                                    {entry.counts
                                        ? (["high", "medium", "low"] as const).map((level) => (
                                              <span className="inline-flex items-center gap-1.5" key={level}>
                                                  <SeverityMark level={SEVERITY[level]} />
                                                  {entry.counts?.[level]} {severityWord(i18n, level)}
                                              </span>
                                          ))
                                        : undefined}
                                    {entry.partial ? (
                                        <span className="text-muted-foreground">
                                            <Trans>nicht alles konnte geprüft werden</Trans>
                                        </span>
                                    ) : undefined}
                                </>
                            )}
                        </Link>
                    </li>
                ))}
            </ol>
        </section>
    );
};
