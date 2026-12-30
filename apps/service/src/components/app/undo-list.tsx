import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useMutation } from "@lunora/react";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";

import type { Shard } from "~/components/app/me-context";
import { Button } from "~/components/ui/button";
import { usePostHog } from "~/hooks/use-posthog";
import { errorMessage } from "~/lib/errors";
import { STATUS_LABEL } from "~/lib/finding-status";
import { findingKey, keysApart, statusCalls } from "~/lib/status-change";
import type { StatusChange, StatusOf } from "~/lib/status-change";
import { api } from "../../../lunora/_generated/api";

/** Gives findings the status named with each. */
export const useSetStatuses = (shard: Shard): { pending: boolean; setStatuses: (findings: readonly StatusOf[]) => Promise<void> } => {
    const { mutate, pending } = useMutation(api.findings.setStatusMany);
    const { capture } = usePostHog();

    return {
        pending,
        setStatuses: async (findings) => {
            for (const { items, status } of statusCalls(findings)) {
                // eslint-disable-next-line no-await-in-loop -- each call must finish before the next, which the write limit counts
                await mutate({ items, status }, shard);
                capture("finding_status_changed", { count: items.length, status });
            }
        },
    };
};

/** The line where a row was: what became of it, and the way back. */
const UndoRow = ({ change, onUndone, shard }: { change: StatusChange; onUndone: () => void; shard: Shard }): ReactNode => {
    const { i18n } = useLingui();
    const { pending, setStatuses } = useSetStatuses(shard);
    const [failure, setFailure] = useState<string>();
    const button = useRef<HTMLButtonElement>(null);
    const textId = useId();

    // The focus was in the row that has just left. It stays at this place in the list, and the next Tab goes to the next row.
    useEffect(() => {
        if (document.activeElement === document.body) {
            button.current?.focus({ preventScroll: true });
        }
    }, []);

    const undo = async (): Promise<void> => {
        setFailure(undefined);

        try {
            await setStatuses(change.before);
            onUndone();
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    return (
        <li className="bg-tint flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
            <p className="text-body-sm min-w-0 flex-1 basis-60 [overflow-wrap:anywhere]" id={textId}>
                <Trans>
                    „{change.title}“ steht jetzt auf „{i18n._(STATUS_LABEL[change.status])}“.
                </Trans>
                {change.before.length > 1 ? (
                    <>
                        {" "}
                        <span className="text-muted-foreground whitespace-nowrap">
                            <Plural one="# Beobachtung" other="# Beobachtungen" value={change.before.length} />
                        </span>
                    </>
                ) : undefined}
            </p>
            <Button aria-describedby={textId} disabled={pending} onClick={() => void undo()} ref={button} size="sm" variant="outline">
                <Trans>Rückgängig</Trans>
            </Button>
            {failure ? (
                <p className="text-body-sm basis-full" role="alert">
                    {failure}
                </p>
            ) : undefined}
        </li>
    );
};

/** A row of the list and the findings (`findingKey`) it stands for. */
export interface UndoListEntry {
    findings: readonly string[];
    key: string;
    row: (onChanged: (change: StatusChange) => void) => ReactNode;
}

/**
 * A list of observations in which a status can be taken back. A row whose new status takes it out of the list leaves a line in its
 * place that says so and undoes it, also when it was the last one (`empty` is then shown above). The line goes with the next change,
 * and when the list shows another selection (`scope`).
 */
export const UndoList = ({ empty, entries, scope = "", shard }: { empty?: ReactNode; entries: readonly UndoListEntry[]; scope?: string; shard: Shard }): ReactNode => {
    const list = useRef<HTMLUListElement>(null);
    const returning = useRef<string>(undefined);
    const [last, setLast] = useState<{ at: number; change: StatusChange; key: string; scope: string }>();
    const present = new Set(entries.flatMap((entry) => entry.findings));
    const gone = last?.scope === scope ? last.change.before.filter((finding) => !present.has(findingKey(finding))) : [];
    const keys = keysApart(entries.map((entry) => entry.key));
    const index = last === undefined ? -1 : keys.indexOf(last.key);
    // Under its group while other websites of it are still listed, else where the row was.
    const at = index === -1 ? Math.min(last?.at ?? 0, entries.length) : index + 1;

    // The list is read again shortly before or after the undo has been answered, so every render looks for the row: once it is back, its
    // status takes the focus the button had.
    useEffect(() => {
        const row = returning.current === undefined ? -1 : keys.indexOf(returning.current);

        if (row !== -1) {
            returning.current = undefined;
            list.current?.children[row]?.querySelector<HTMLElement>("[data-status-select] [role=combobox]")?.focus({ preventScroll: true });
        }
    });

    const rows = entries.map((entry, position) => {
        const key = keys[position] ?? entry.key;

        return <Fragment key={key}>{entry.row((change) => setLast({ at: position, change, key, scope }))}</Fragment>;
    });

    if (last && gone.length > 0) {
        rows.splice(
            at,
            0,
            <UndoRow
                change={{ ...last.change, before: gone }}
                key={`undo:${last.key}:${last.change.status}`}
                onUndone={() => {
                    returning.current = last.key;
                    setLast(undefined);
                }}
                shard={shard}
            />,
        );
    }

    return (
        <>
            {entries.length === 0 ? empty : undefined}
            {rows.length > 0 ? (
                <ul className="divide-y rounded-md border" ref={list}>
                    {rows}
                </ul>
            ) : undefined}
        </>
    );
};
