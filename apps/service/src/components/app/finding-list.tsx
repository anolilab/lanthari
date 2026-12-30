import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";
import { ChevronDownIcon } from "lucide-react";
import { useId, useState } from "react";
import type { ReactNode } from "react";

import type { Shard } from "~/components/app/me-context";
import { Badge } from "~/components/ui/badge";
import { OptionSelect } from "~/components/ui/option-select";
import { errorMessage } from "~/lib/errors";
import { findingElementId } from "~/lib/finding-id";
import type { FindingGroup } from "~/lib/finding-groups";
import { STATUS_LABEL } from "~/lib/finding-status";
import { statusOfLabel } from "~/lib/intl/messages";
import { SEVERITY, severityWord } from "~/lib/severity-word";
import { findingKey, keysApart } from "~/lib/status-change";
import type { StatusChange } from "~/lib/status-change";
import { cn } from "~/lib/utils";
import type { AcrossRow } from "../../../lunora/findings";
import type { FindingStatus } from "../../../lunora/lib/finding-status";
import { FINDING_STATUSES } from "../../../lunora/lib/finding-status";
import { AssigneeSelect } from "./assignee-select";
import { IssueMenu } from "./issue-menu";
import { SeverityMark } from "./marks";
import { pathOfPage, StatusSelect } from "./observations";
import { UndoList, useSetStatuses } from "./undo-list";
import type { UndoListEntry } from "./undo-list";

interface Triage {
    canTriage: boolean;
    onChanged: (change: StatusChange) => void;
    shard: Shard;
}

/**
 * One observation of one website. `nested` is a row under its finding: the finding's title is already above, so the row
 * leads with the website.
 */
const FindingRow = ({ canTriage, nested = false, onChanged, row, shard }: Triage & { nested?: boolean; row: AcrossRow }): ReactNode => {
    const { i18n } = useLingui();
    const run = { hash: findingElementId(row.anchor), params: { runId: row.runId, siteId: row.siteId }, to: "/sites/$siteId/runs/$runId" } as const;

    return (
        <li
            className={cn(
                "grid items-start gap-x-3 gap-y-1 py-3",
                nested
                    ? "grid-cols-[minmax(0,1fr)] @min-[40rem]:grid-cols-[minmax(0,1fr)_auto]"
                    : "grid-cols-[1rem_minmax(0,1fr)] px-4 @min-[52rem]:grid-cols-[1rem_minmax(0,1fr)_auto]",
            )}
        >
            {nested ? undefined : (
                <span className="pt-1.5">
                    <SeverityMark level={SEVERITY[row.severity]} />
                </span>
            )}
            <div className="grid min-w-0 gap-1">
                <p>
                    <Link className="font-semibold underline-offset-[0.2em] [@media(hover:hover)]:hover:underline" {...run}>
                        {nested ? row.siteName : row.title}
                    </Link>{" "}
                    {row.fresh && !nested ? (
                        <Badge className="align-middle" variant="new">
                            <Trans>neu</Trans>
                        </Badge>
                    ) : undefined}
                </p>
                <p className="text-caption text-muted-foreground">
                    {nested ? (
                        [row.clientName, row.page === null ? undefined : pathOfPage(row.page)].filter(Boolean).join(" · ")
                    ) : (
                        <>
                            <Link
                                className="underline-offset-[0.2em] [@media(hover:hover)]:hover:underline"
                                params={{ siteId: row.siteId }}
                                to="/sites/$siteId"
                            >
                                {row.siteName}
                            </Link>
                            {row.clientName ? ` · ${row.clientName}` : ""} · {severityWord(i18n, row.severity)}
                        </>
                    )}
                </p>
            </div>
            <div className={cn("flex flex-wrap items-start gap-2", !nested && "col-start-2 @min-[52rem]:col-start-3")}>
                <AssigneeSelect anchor={row.anchor} assigneeId={row.assigneeId} canTriage={canTriage} shard={shard} siteId={row.siteId} title={row.title} />
                <StatusSelect anchor={row.anchor} canTriage={canTriage} onChanged={onChanged} shard={shard} siteId={row.siteId} status={row.status} title={row.title} />
                <IssueMenu anchor={row.anchor} runId={row.runId} siteId={row.siteId} title={row.title} />
            </div>
        </li>
    );
};

/** One status for every website the finding is on; a mixed one shows as such until someone picks. */
const GroupStatus = ({ canTriage, group, onChanged, shard }: Triage & { group: FindingGroup }): ReactNode => {
    const { i18n, t } = useLingui();
    const { pending, setStatuses } = useSetStatuses(shard);
    const [failure, setFailure] = useState<string>();

    if (!canTriage) {
        return <span className="text-body-sm text-muted-foreground">{group.status ? i18n._(STATUS_LABEL[group.status]) : t`Status gemischt`}</span>;
    }

    const change = async (next: FindingStatus): Promise<void> => {
        if (pending) {
            return;
        }

        setFailure(undefined);

        const before = group.rows.filter((row) => row.status !== next).map(({ anchor, siteId, status }) => ({ anchor, siteId, status }));

        try {
            await setStatuses(before.map((finding) => ({ ...finding, status: next })));
            onChanged({ before, status: next, title: group.title });
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    return (
        <div className="grid justify-items-start gap-1" data-status-select="">
            {/* Dimmed, not disabled, while it saves: see `StatusSelect`. */}
            <OptionSelect
                aria-label={statusOfLabel(i18n, group.title)}
                className={cn("w-auto", pending && "opacity-50")}
                onValueChange={(next) => void change(next as FindingStatus)}
                size="sm"
                value={group.status ?? ""}
            >
                {group.status ? undefined : (
                    <option disabled value="">
                        {t`Status gemischt`}
                    </option>
                )}
                {FINDING_STATUSES.map((value) => (
                    <option key={value} value={value}>
                        {i18n._(STATUS_LABEL[value])}
                    </option>
                ))}
            </OptionSelect>
            {failure ? (
                <p className="text-body-sm max-w-[20rem]" role="alert">
                    {failure}
                </p>
            ) : undefined}
        </div>
    );
};

/** A finding found on several websites: its title and where, a status for all of them, and the websites underneath. */
const FindingGroupRow = ({ canTriage, group, onChanged, shard }: Triage & { group: FindingGroup }): ReactNode => {
    const { i18n } = useLingui();
    const [open, setOpen] = useState(false);
    const listId = useId();
    const keys = keysApart(group.rows.map((row) => findingKey(row)));

    return (
        <li className="px-4 py-3">
            <div className="grid grid-cols-[1rem_minmax(0,1fr)] items-start gap-x-3 gap-y-1 @min-[40rem]:grid-cols-[1rem_minmax(0,1fr)_auto]">
                <span className="pt-1.5">
                    <SeverityMark level={SEVERITY[group.severity]} />
                </span>
                <button
                    aria-controls={listId}
                    aria-expanded={open}
                    className="grid min-w-0 gap-1 text-left"
                    onClick={() => setOpen((value) => !value)}
                    type="button"
                >
                    <span>
                        <span className="font-semibold">{group.title}</span>{" "}
                        <span className="inline-flex items-center gap-2 align-middle">
                            {group.fresh ? (
                                <Badge variant="new">
                                    <Trans>neu</Trans>
                                </Badge>
                            ) : undefined}
                            <ChevronDownIcon aria-hidden="true" className={cn("text-muted-foreground size-4 transition-transform", open && "rotate-180")} />
                        </span>
                    </span>
                    <span className="text-caption text-muted-foreground">
                        <Plural one="# Website" other="# Websites" value={group.sites} />
                        {group.clients.length > 0 ? ` · ${group.clients.join(", ")}` : ""} · {severityWord(i18n, group.severity)}
                    </span>
                </button>
                <div className="col-start-2 @min-[40rem]:col-start-3">
                    <GroupStatus canTriage={canTriage} group={group} onChanged={onChanged} shard={shard} />
                </div>
            </div>
            {open ? (
                <ul className="mt-2 ml-7 divide-y border-l-2 pl-3" id={listId}>
                    {group.rows.map((row, position) => (
                        <FindingRow
                            canTriage={canTriage}
                            key={keys[position]}
                            nested
                            onChanged={onChanged}
                            row={row}
                            shard={shard}
                        />
                    ))}
                </ul>
            ) : undefined}
        </li>
    );
};

/**
 * The list of observations: one entry per finding when `groups` is given (a finding on one website stays a plain row), else one per
 * observation. `scope` names the selection it shows; a selection without any shows `empty`.
 */
export const FindingList = ({
    canTriage,
    empty,
    groups,
    rows,
    scope,
    shard,
}: Omit<Triage, "onChanged"> & { empty?: ReactNode; groups: readonly FindingGroup[] | undefined; rows: readonly AcrossRow[]; scope?: string }): ReactNode => {
    const single = (key: string, row: AcrossRow): UndoListEntry => ({
        findings: [findingKey(row)],
        key,
        row: (onChanged) => <FindingRow canTriage={canTriage} onChanged={onChanged} row={row} shard={shard} />,
    });

    return (
        <UndoList
            empty={empty}
            entries={
                groups
                    ? groups.map((group) =>
                          group.rows.length === 1
                              ? single(group.key, group.rows[0] as AcrossRow)
                              : {
                                    findings: group.rows.map((row) => findingKey(row)),
                                    key: group.key,
                                    row: (onChanged) => <FindingGroupRow canTriage={canTriage} group={group} onChanged={onChanged} shard={shard} />,
                                },
                      )
                    : rows.map((row) => single(findingKey(row), row))
            }
            scope={scope}
            shard={shard}
        />
    );
};
