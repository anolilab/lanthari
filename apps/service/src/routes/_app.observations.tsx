import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useLunora, useQuery } from "@lunora/react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";

import { assigneeFilterOptions, useMembers } from "~/components/app/assignee-select";
import { FindingList } from "~/components/app/finding-list";
import { useMe, type Shard } from "~/components/app/me-context";
import type { FindingStatus } from "../../lunora/lib/finding-status";
import { FINDING_STATUSES } from "../../lunora/lib/finding-status";
import { STATUS_LABEL } from "~/lib/finding-status";
import { PageHead } from "~/components/app/page-head";
import { groupFindings } from "~/lib/finding-groups";
import { Button } from "~/components/ui/button";
import { downloadText } from "~/lib/download";
import { errorMessage } from "~/lib/errors";
import { OptionSelect } from "~/components/ui/option-select";
import { severityWord } from "~/lib/severity-word";
import { api } from "../../lunora/_generated/api";
import { applyAcross } from "../../lunora/lib/across";
import { can } from "../../lunora/lib/permissions";

type Severity = "high" | "low" | "medium";

interface Search {
    /** `me`, `nobody` or a member's id; no value is everyone's. */
    assignee?: string;
    client?: string;
    severity?: Severity;
    status?: FindingStatus | "all";
    /** `single` lists every observation on its own; no value groups the ones of one rule. */
    view?: "single";
}

export const Route = createFileRoute("/_app/observations")({
    component: ObservationsPage,
    // The filters are in the address, so a filtered list can be bookmarked or sent to a colleague.
    validateSearch: (search: Record<string, unknown>): Search => ({
        ...(typeof search["assignee"] === "string" && search["assignee"] !== "" ? { assignee: search["assignee"].slice(0, 200) } : {}),
        ...(typeof search["client"] === "string" && search["client"] !== "" ? { client: search["client"] } : {}),
        ...(search["severity"] === "high" || search["severity"] === "medium" || search["severity"] === "low" ? { severity: search["severity"] } : {}),
        ...(search["status"] === "all" || (FINDING_STATUSES as ReadonlyArray<unknown>).includes(search["status"]) ? { status: search["status"] as FindingStatus | "all" } : {}),
        ...(search["view"] === "single" ? { view: "single" as const } : {}),
    }),
});

/**
 * Every website's open observations in one list, from each website's latest finished check: what an agency works
 * through. New ones first, then by severity. Filters for status, severity and client; the status is set right here.
 */
// react-doctor-disable-next-line react-doctor/no-high-complexity-react-function -- a list page whose branches are the plain filter, loading and empty states of one list
function ObservationsPage() {
    const { organizationId, orgRole, userId } = useMe();
    const { i18n, t } = useLingui();
    const search = Route.useSearch();
    const navigate = useNavigate({ from: Route.fullPath });
    const rows = useQuery(api.findings.across, {}, { shardKey: organizationId });
    const status = search.status ?? "open";
    const shard = { shardKey: organizationId };
    // The filter carries the client's id.
    const clients = [...new Map((rows ?? []).flatMap((row) => (row.clientId === null || row.clientName === null ? [] : [[row.clientId, row.clientName] as const])))].toSorted((a, b) => a[1].localeCompare(b[1]));
    const people = useMembers();
    const filters = useRef<HTMLFormElement>(null);
    const viewId = useId();
    const filtered = [search.assignee, search.client, search.severity, search.status].some((value) => value !== undefined);
    // The address says `me` and `nobody`; the filter takes the person's id and `none`.
    const assignee = search.assignee === "me" ? userId : search.assignee === "nobody" ? "none" : search.assignee;
    // The address says `all`; the filter and the export call it `alle`.
    const filter = { assignee, client: search.client, severity: search.severity, status: search.status === "all" ? ("alle" as const) : search.status };
    const shown = applyAcross(rows ?? [], filter);
    const groups = search.view === "single" ? undefined : groupFindings(shown);
    const set = (next: Partial<Search>): void => {
        void navigate({ replace: true, search: (previous) => ({ ...previous, ...next }) });
    };

    return (
        <>
            <PageHead subtitle={t`Aus der letzten Prüfung jeder Website`} title={t`Beobachtungen`} />
            <div className="grid gap-4">
                <form
                    aria-label={t`Beobachtungen filtern`}
                    className="grid grid-cols-2 items-end gap-3 @min-[40rem]:flex @min-[40rem]:flex-wrap"
                    onSubmit={(event) => event.preventDefault()}
                    ref={filters}
                >
                    <label className="grid gap-1 text-caption text-muted-foreground">
                        <Trans>Status</Trans>
                        <OptionSelect className="w-full @min-[40rem]:w-auto" onValueChange={(next) => set({ status: next === "open" ? undefined : next })} value={status}>
                            {FINDING_STATUSES.map((value) => (
                                <option key={value} value={value}>
                                    {i18n._(STATUS_LABEL[value])}
                                </option>
                            ))}
                            <option value="all">{t`alle`}</option>
                        </OptionSelect>
                    </label>
                    <label className="grid gap-1 text-caption text-muted-foreground">
                        <Trans>Schweregrad</Trans>
                        <OptionSelect className="w-full @min-[40rem]:w-auto" onValueChange={(next) => set({ severity: next === "" ? undefined : next })} value={search.severity ?? ""}>
                            <option value="">{t`alle`}</option>
                            {(["high", "medium", "low"] as const).map((value) => (
                                <option key={value} value={value}>
                                    {severityWord(i18n, value)}
                                </option>
                            ))}
                        </OptionSelect>
                    </label>
                    <label className="grid gap-1 text-caption text-muted-foreground">
                        <Trans>Zugewiesen</Trans>
                        <OptionSelect className="w-full @min-[40rem]:w-auto" onValueChange={(next) => set({ assignee: next === "" ? undefined : next })} value={search.assignee ?? ""}>
                            {assigneeFilterOptions(people)}
                        </OptionSelect>
                    </label>
                    {clients.length > 0 ? (
                        <label className="grid gap-1 text-caption text-muted-foreground">
                            <Trans>Kunde</Trans>
                            <OptionSelect className="w-full @min-[40rem]:w-auto" onValueChange={(next) => set({ client: next === "" ? undefined : next })} value={search.client ?? ""}>
                                <option value="">{t`alle`}</option>
                                {clients.map(([key, name]) => (
                                    <option key={key} value={key}>
                                        {name}
                                    </option>
                                ))}
                            </OptionSelect>
                        </label>
                    ) : undefined}
                    <div aria-labelledby={viewId} className="col-span-full grid gap-1" role="group">
                        <span className="text-caption text-muted-foreground" id={viewId}>
                            <Trans>Ansicht</Trans>
                        </span>
                        <div className="flex">
                            <Button aria-pressed={search.view !== "single"} onClick={() => set({ view: undefined })} type="button" variant={search.view === "single" ? "outline" : "default"}>
                                <Trans>Nach Befund</Trans>
                            </Button>
                            <Button aria-pressed={search.view === "single"} onClick={() => set({ view: "single" })} type="button" variant={search.view === "single" ? "default" : "outline"}>
                                <Trans>Einzeln</Trans>
                            </Button>
                        </div>
                    </div>
                </form>
                <div className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-2 text-body-sm">
                    <p aria-live="polite" className="text-muted-foreground">
                        {rows === undefined ? undefined : <Plural one="# Beobachtung" other="# Beobachtungen" value={shown.length} />}
                    </p>
                    {filtered ? (
                        <Link
                            className="text-link underline underline-offset-[0.2em] [@media(hover:hover)]:hover:text-foreground"
                            // The link leaves with the filters; the first of them takes the focus.
                            onClick={() => filters.current?.querySelector<HTMLElement>("[role=combobox]")?.focus()}
                            replace
                            search={search.view === undefined ? {} : { view: search.view }}
                            to="/observations"
                        >
                            <Trans>Auswahl zurücksetzen</Trans>
                        </Link>
                    ) : undefined}
                    {can(orgRole, "runs.export") && rows !== undefined && shown.length > 0 ? <CsvDownload filter={filter} shard={shard} /> : undefined}
                </div>
                {rows === undefined ? (
                    <p aria-busy="true" className="text-body-sm text-muted-foreground">
                        <Trans>Lädt …</Trans>
                    </p>
                ) : rows.length === 0 ? (
                    <p className="text-muted-foreground">
                        <Trans>Noch keine abgeschlossene Prüfung. Die Beobachtungen jeder Website erscheinen hier nach ihrer ersten Prüfung.</Trans>
                    </p>
                ) : (
                    <FindingList
                        canTriage={can(orgRole, "findings.triage")}
                        empty={
                            <p className="text-muted-foreground">
                                {status === "open" ? <Trans>Keine offenen Beobachtungen für diese Auswahl.</Trans> : <Trans>Keine Beobachtungen für diese Auswahl.</Trans>}
                            </p>
                        }
                        groups={groups}
                        rows={shown}
                        scope={JSON.stringify(search)}
                        shard={shard}
                    />
                )}
            </div>
        </>
    );
}

/** The list as it is filtered right now, as a CSV file. A Free organisation gets the plan error from the server. */
const CsvDownload = ({ filter, shard }: { filter: { assignee: string | undefined; client: string | undefined; severity: Severity | undefined; status: FindingStatus | "alle" | undefined }; shard: Shard }): ReactNode => {
    const { i18n } = useLingui();
    const client = useLunora();
    const [failure, setFailure] = useState<string>();
    const locale = i18n.locale === "en" ? "en" : "de";

    // One read when the person asks: nothing stays subscribed, and a failed read leaves the next click working.
    const download = async (): Promise<void> => {
        setFailure(undefined);

        try {
            const file = await client.query(
                api.findings.exportAcross,
                { ...(filter.assignee === undefined ? {} : { assignee: filter.assignee }), ...(filter.client === undefined ? {} : { client: filter.client }), locale, ...(filter.severity === undefined ? {} : { severity: filter.severity }), ...(filter.status === undefined ? {} : { status: filter.status }) },
                shard,
            );

            downloadText(file.filename, file.csv, "text/csv;charset=utf-8");
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    return (
        <div className="ms-auto grid gap-1">
            <Button onClick={() => void download()} size="sm" variant="outline">
                <Trans>CSV herunterladen</Trans>
            </Button>
            {failure ? (
                <p className="max-w-[20rem] text-body-sm" role="alert">
                    {failure}
                </p>
            ) : undefined}
        </div>
    );
};
