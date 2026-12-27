import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useMutation, useQuery } from "@lunora/react";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";

import { Badge } from "~/components/ui/badge";
import { OptionSelect } from "~/components/ui/option-select";
import type { Shard } from "~/components/app/me-context";
import { usePostHog } from "~/hooks/use-posthog";
import { errorMessage } from "~/lib/errors";
import { cn } from "~/lib/utils";
import { SEVERITY, SEVERITY_WORD } from "~/lib/severity-word";
import { api } from "../../../lunora/_generated/api";
import { anchorOf, isBehindLogin } from "../../../lunora/lib/findings";
import { readReport } from "../../../lunora/lib/report";
import type { ReportFinding } from "../../../lunora/lib/report";
import { findingElementId } from "~/lib/finding-id";
import type { FindingStatus } from "../../../lunora/lib/finding-status";
import { FINDING_STATUSES, notFoundAgainAt } from "../../../lunora/lib/finding-status";
import { STATUS_LABEL } from "~/lib/finding-status";
import { lastSeenOn, statusOfLabel } from "~/lib/intl/messages";
import { formatWhen } from "~/lib/site-row";
import { AssigneeSelect } from "./assignee-select";
import { IssueMenu } from "./issue-menu";
import { BehindLoginMark, SeverityMark } from "./marks";
import { NotFoundAgain } from "./not-found-again";
import { asRunId, asSiteId } from "~/lib/ids";
import { findingKey } from "~/lib/status-change";
import type { StatusChange } from "~/lib/status-change";
import { UndoList } from "./undo-list";
import type { UndoListEntry } from "./undo-list";

/*
 * A website's observations from its latest finished check, where people read them and decide: new ones first, then by
 * severity, each with its status. A status set here is the same one an agent sets over MCP; a later check that no longer finds the finding sets it too, and says so.
 */


const ORDER: Record<string, number> = { high: 0, low: 2, medium: 1 };


/** Where an observation was made, for one line under its title: the first page it names, as a path. */
const whereOf = (finding: ReportFinding): string | undefined => {
    const urls = Array.isArray(finding["urls"]) ? (finding["urls"] as unknown[]).filter((url): url is string => typeof url === "string") : [];
    const first = urls[0];

    if (first === undefined) {
        return undefined;
    }

    try {
        const { pathname } = new URL(first);

        return urls.length > 1 ? `${pathname} +${String(urls.length - 1)}` : pathname;
    } catch {
        return undefined;
    }
};

/** The path of a page address, for one line under a title. */
export const pathOfPage = (page: string): string | undefined => {
    try {
        const { pathname, search } = new URL(page);

        return `${pathname}${search}`;
    } catch {
        return undefined;
    }
};

/** One observation to list: what the latest check read, or a finding carried over from an earlier check because its page was not read again. */
interface Item {
    anchor: string;
    /** About a page behind the site's login. */
    behindLogin: boolean;
    /** The finding as the report has it; missing on a carried one, whose text is in the report of the check that last saw it. */
    finding?: ReportFinding;
    /** `runId` is missing when the check that saw it is no longer kept. */
    lastSeen?: { at: number; runId: string | undefined };
    needsLegalReview: boolean;
    severity: string;
    title: string;
    where: string | undefined;
}

interface Props {
    canTriage: boolean;
    /** The anchors that are new in this check. */
    fresh: ReadonlySet<string>;
    runId: string;
    shard: Shard;
    siteId: string;
}

export const Observations = ({ canTriage, fresh, runId, shard, siteId }: Props): ReactNode => {
    const stored = useQuery(api.runs.get, { runId: asRunId(runId) }, shard);
    const states = useQuery(api.findings.list, { siteId: asSiteId(siteId) }, shard);
    const runs = useQuery(api.runs.list, { siteId: asSiteId(siteId) }, { ...shard, onError: () => undefined });
    const [showSet, setShowSet] = useState(false);

    if (stored === undefined || states === undefined) {
        return (
            <p aria-busy="true" className="text-body-sm text-muted-foreground">
                <Trans>Lädt …</Trans>
            </p>
        );
    }

    const report = stored.report ? readReport(stored.report) : undefined;
    const statusOf = new Map(states.map((row) => [row.anchor, row.status as FindingStatus]));
    const assigneeOf = new Map(states.map((row) => [row.anchor, row.assigneeId ?? null]));
    const read = (report?.findings ?? [])
        .filter((finding) => finding.severity in ORDER)
        .map((finding): Item => {
            return { anchor: anchorOf(finding), behindLogin: isBehindLogin(finding.ruleId), finding, needsLegalReview: finding.needsLegalReview === true, severity: finding.severity, title: finding.title, where: whereOf(finding) };
        });
    // Findings of pages this check did not read are the earlier ones, kept as they were, with the check that last saw them.
    const carried = stored.run.findings
        .filter((finding) => finding.lastSeenRunId !== undefined && finding.lastSeenAt !== undefined && finding.severity in ORDER)
        .map((finding): Item => {
            return {
                anchor: finding.key,
                behindLogin: isBehindLogin(finding.ruleId),
                lastSeen: { at: finding.lastSeenAt ?? 0, runId: (runs ?? []).some((run) => run._id === finding.lastSeenRunId) ? String(finding.lastSeenRunId) : undefined },
                needsLegalReview: false,
                severity: finding.severity,
                title: finding.title,
                where: finding.page === undefined ? undefined : pathOfPage(finding.page),
            };
        });
    const findings = [...read, ...carried].sort((a, b) => Number(fresh.has(b.anchor)) - Number(fresh.has(a.anchor)) || (ORDER[a.severity] ?? 3) - (ORDER[b.severity] ?? 3));
    // What a person already set aside (ignored, false positive) or fixed waits below the open ones, out of the way.
    const open = findings.filter(({ anchor }) => (statusOf.get(anchor) ?? "open") === "open");
    const set = findings.filter(({ anchor }) => (statusOf.get(anchor) ?? "open") !== "open");

    const entry = (item: Item): UndoListEntry => ({
        findings: [findingKey({ anchor: item.anchor, siteId })],
        key: item.anchor,
        row: (onChanged) => (
            <ObservationRow
                assigneeId={assigneeOf.get(item.anchor) ?? null}
                canTriage={canTriage}
                isNew={fresh.has(item.anchor)}
                item={item}
                onChanged={onChanged}
                runId={runId}
                shard={shard}
                siteId={siteId}
                status={statusOf.get(item.anchor) ?? "open"}
            />
        ),
    });

    if (findings.length === 0) {
        return (
            <p>
                <Trans>Keine Beobachtungen in dem, was geprüft wurde.</Trans>
            </p>
        );
    }

    return (
        <div className="grid gap-3">
            <UndoList
                empty={
                    <p>
                        <Trans>Alle Beobachtungen sind bearbeitet.</Trans>
                    </p>
                }
                entries={open.map((item) => entry(item))}
                shard={shard}
            />
            {set.length > 0 ? (
                <div className="grid gap-3">
                    <button
                        aria-expanded={showSet}
                        className="w-fit text-body-sm text-link underline underline-offset-[0.2em]"
                        onClick={() => setShowSet((value) => !value)}
                        type="button"
                    >
                        {showSet ? (
                            <Trans>Bearbeitete ausblenden</Trans>
                        ) : (
                            <Plural one="# bearbeitete Beobachtung zeigen" other="# bearbeitete Beobachtungen zeigen" value={set.length} />
                        )}
                    </button>
                    {showSet ? <UndoList entries={set.map((item) => entry(item))} shard={shard} /> : undefined}
                </div>
            ) : undefined}
        </div>
    );
};

/**
 * A finding's status: a select that saves on change for those who may triage, the word for everyone else. Under "erledigt", a
 * note when a later check set it (`verifiedAt`) rather than a person.
 */
export const StatusSelect = ({
    anchor,
    canTriage,
    onChanged,
    shard,
    siteId,
    status,
    title,
    verifiedAt,
}: {
    anchor: string;
    canTriage: boolean;
    /** Told once the status is set, for a list that offers to take it back. */
    onChanged?: (change: StatusChange) => void;
    shard: Shard;
    siteId: string;
    status: FindingStatus;
    title: string;
    verifiedAt?: number | null | undefined;
}): ReactNode => {
    const { i18n } = useLingui();
    const { mutate: setStatus, pending } = useMutation(api.findings.setStatus);
    const { capture } = usePostHog();
    const [failure, setFailure] = useState<string>();

    const change = async (next: FindingStatus): Promise<void> => {
        if (pending) {
            return;
        }

        setFailure(undefined);

        try {
            await setStatus({ anchor, siteId: asSiteId(siteId), status: next }, shard);
            capture("finding_status_changed", { count: 1, status: next });
            onChanged?.({ before: [{ anchor, siteId, status }], status: next, title });
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    if (!canTriage) {
        const word = <span className="text-body-sm text-muted-foreground">{i18n._(STATUS_LABEL[status])}</span>;

        return notFoundAgainAt({ status, verifiedAt }) === undefined ? (
            word
        ) : (
            <div className="grid gap-1">
                {word}
                <NotFoundAgain status={status} verifiedAt={verifiedAt} />
            </div>
        );
    }

    return (
        <div className="grid gap-1" data-status-select="">
            {/* Dimmed while it saves, not disabled: the closing menu gives the focus back to it, which a disabled control cannot take. */}
            <OptionSelect aria-label={statusOfLabel(i18n, title)} className={cn("w-auto", pending && "opacity-50")} onValueChange={(next) => void change(next)} size="sm" value={status}>
                {FINDING_STATUSES.map((value) => (
                    <option key={value} value={value}>
                        {i18n._(STATUS_LABEL[value])}
                    </option>
                ))}
            </OptionSelect>
            <NotFoundAgain status={status} verifiedAt={verifiedAt} />
            {failure ? (
                <p className="max-w-[20rem] text-body-sm" role="alert">
                    {failure}
                </p>
            ) : undefined}
        </div>
    );
};

const ObservationRow = ({
    assigneeId,
    canTriage,
    isNew,
    item,
    onChanged,
    runId,
    shard,
    siteId,
    status,
}: {
    assigneeId: string | null;
    canTriage: boolean;
    isNew: boolean;
    item: Item;
    onChanged: (change: StatusChange) => void;
    runId: string;
    shard: Shard;
    siteId: string;
    status: FindingStatus;
}): ReactNode => {
    const { i18n } = useLingui();
    const level = SEVERITY[item.severity as keyof typeof SEVERITY];
    const { anchor, finding, lastSeen, title, where } = item;

    return (
        <li className="grid grid-cols-[1rem_minmax(0,1fr)] items-start gap-x-3 gap-y-1 px-4 py-3 @min-[52rem]:grid-cols-[1rem_minmax(0,1fr)_auto]">
            <span className="pt-1.5">{level ? <SeverityMark level={level} /> : undefined}</span>
            <div className="grid min-w-0 gap-1">
                <p>
                    <Link
                        className="font-semibold underline-offset-[0.2em] [@media(hover:hover)]:hover:underline"
                        hash={findingElementId(anchor)}
                        params={{ runId: lastSeen?.runId ?? runId, siteId }}
                        to="/sites/$siteId/runs/$runId"
                    >
                        {title}
                    </Link>{" "}
                    {isNew ? (
                        <Badge className="align-middle" variant="new">
                            <Trans>neu</Trans>
                        </Badge>
                    ) : undefined}
                </p>
                <p className="text-caption text-muted-foreground">
                    {level ? i18n._(SEVERITY_WORD[level]) : ""}
                    {where ? (
                        <>
                            {" · "}
                            <span className="[overflow-wrap:anywhere]">{where}</span>
                        </>
                    ) : undefined}
                    {item.behindLogin ? <BehindLoginMark /> : undefined}
                    {item.needsLegalReview ? (
                        <>
                            {" · "}
                            <Trans>rechtlich prüfen</Trans>
                        </>
                    ) : undefined}
                    {lastSeen ? (
                        <>
                            {" · "}
                            {lastSeenOn(i18n, formatWhen(lastSeen.at, i18n))}
                        </>
                    ) : undefined}
                </p>
            </div>
            <div className="col-start-2 flex flex-wrap items-start gap-2 @min-[52rem]:col-start-3">
                <AssigneeSelect anchor={anchor} assigneeId={assigneeId} canTriage={canTriage} shard={shard} siteId={siteId} title={title} />
                <StatusSelect anchor={anchor} canTriage={canTriage} onChanged={onChanged} shard={shard} siteId={siteId} status={status} title={title} />
                {/* A carried finding's text is in the report of the check that last saw it. */}
                <IssueMenu anchor={anchor} finding={finding} runId={lastSeen?.runId ?? runId} siteId={siteId} title={title} />
            </div>
        </li>
    );
};
