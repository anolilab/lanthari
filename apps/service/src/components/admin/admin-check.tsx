import { Trans, useLingui } from "@lingui/react/macro";
import { useAction } from "@lunora/react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import { api } from "../../../lunora/_generated/api";
import type { CheckAdminResult } from "../../../lunora/public-check-admin";
import type { RecentCheck } from "../../../lunora/public-checks";
import { Field } from "~/components/app/field";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { formatDateTime } from "~/lib/dates";
import { errorMessage } from "~/lib/errors";
import { AdminPage, Failure, ListLoading } from "./admin-page";
import { BODY, CELL, HEAD, LABEL, ROW, TABLE, WIDE } from "./cards";

type Done = CheckAdminResult & { kind: "block" | "remove" | "unblock" };

const Outcome = ({ blocked, deleted, host, kind }: Done): ReactNode => {
    if (kind === "unblock") {
        return <Trans>{host} steht nicht mehr auf der Sperrliste.</Trans>;
    }

    return blocked ? (
        <Trans>
            {host}: {deleted} gespeicherte Ergebnisse gelöscht, die Website steht auf der Sperrliste.
        </Trans>
    ) : (
        <Trans>
            {host}: {deleted} gespeicherte Ergebnisse gelöscht. Die Website steht nicht auf der Sperrliste, eine neue Prüfung speichert wieder ein Ergebnis.
        </Trans>
    );
};

/** The websites whose result is still stored, newest first. A new `version` reads the first page again; the list shown before stays until that has arrived. */
const RecentChecks = ({ version }: { version: number }): ReactNode => {
    const { i18n, t } = useLingui();
    const { call: load, pending } = useAction(api.public_check_admin.adminRecent);
    const [checks, setChecks] = useState<RecentCheck[]>();
    const [cursor, setCursor] = useState<string | null>(null);
    const [failure, setFailure] = useState<string>();
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let shown = true;

        setFailure(undefined);

        load({ cursor: null })
            .then((first) => {
                if (shown) {
                    setChecks(first.checks);
                    setCursor(first.cursor);
                }
            })
            .catch((error: unknown) => {
                if (shown) {
                    setFailure(errorMessage(error, i18n));
                }
            });

        return () => {
            shown = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- read per version and attempt; `load` is a new function on every render
    }, [attempt, version]);

    const more = async (): Promise<void> => {
        setFailure(undefined);

        try {
            const next = await load({ cursor });

            setChecks((known) => [...(known ?? []), ...next.checks]);
            setCursor(next.cursor);
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    if (checks === undefined) {
        return failure === undefined ? (
            <ListLoading />
        ) : (
            <>
                <Failure>{failure}</Failure>
                <Button className="justify-self-start" onClick={() => setAttempt((count) => count + 1)} size="sm" variant="outline">
                    <Trans>Noch einmal laden</Trans>
                </Button>
            </>
        );
    }

    if (checks.length === 0) {
        return (
            <p className="text-body-md">
                <Trans>In den letzten sieben Tagen wurde keine Website geprüft.</Trans>
            </p>
        );
    }

    const languages = { de: t`Deutsch`, en: t`Englisch` };

    return (
        <>
            <Card className="p-0">
                <Table className={TABLE}>
                    <caption className="sr-only">
                        <Trans>Zuletzt geprüfte Websites</Trans>
                    </caption>
                    <TableHeader className={HEAD}>
                        <TableRow>
                            <TableHead>
                                <Trans>Website</Trans>
                            </TableHead>
                            <TableHead>
                                <Trans>Geprüft am</Trans>
                            </TableHead>
                            <TableHead>
                                <Trans>Sprache</Trans>
                            </TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody className={BODY}>
                        {checks.map(({ checkedAt, locale, origin }) => (
                            <TableRow className={ROW} key={`${origin} ${locale} ${String(checkedAt)}`}>
                                <TableCell className={`${CELL} ${WIDE} font-semibold whitespace-normal [overflow-wrap:anywhere]`} translate="no">
                                    {origin.replace(/^https?:\/\//u, "")}
                                </TableCell>
                                <TableCell className={`${CELL} ${LABEL} tabular-nums`} data-label={t`Geprüft am`}>
                                    {formatDateTime(checkedAt, i18n)}
                                </TableCell>
                                <TableCell className={`${CELL} ${LABEL}`} data-label={t`Sprache`}>
                                    {languages[locale]}
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </Card>
            <Failure>{failure}</Failure>
            {cursor === null ? undefined : (
                <Button className="justify-self-start" disabled={pending} onClick={() => void more()} size="sm" variant="outline">
                    <Trans>Mehr laden</Trans>
                </Button>
            )}
        </>
    );
};

/**
 * The answer to an objection to the free check: delete a website's stored results, keep it off the check for good, or take it off the list again.
 * Below it, the websites checked in the last days.
 * The three buttons are the three platform-admin actions of `lunora/public-check-admin.ts`; the host or the address is all they take.
 */
export const AdminCheck = (): ReactNode => {
    const { i18n, t } = useLingui();
    const { call: remove, pending: removing } = useAction(api.public_check_admin.adminRemoveHost);
    const { call: block, pending: blocking } = useAction(api.public_check_admin.adminBlockHost);
    const { call: unblock, pending: unblocking } = useAction(api.public_check_admin.adminUnblockHost);
    const [host, setHost] = useState("");
    const [done, setDone] = useState<Done>();
    const [failure, setFailure] = useState<string>();
    // Counts the changes made here: each one reads the list again.
    const [changes, setChanges] = useState(0);
    const busy = removing || blocking || unblocking;

    const run = async (kind: Done["kind"], change: () => Promise<CheckAdminResult>): Promise<void> => {
        setFailure(undefined);
        setDone(undefined);

        try {
            setDone({ ...(await change()), kind });
            setChanges((count) => count + 1);
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    return (
        <AdminPage subtitle={<Trans>Geprüfte Websites, Ergebnisse löschen, Websites ausnehmen</Trans>} title={t`Kostenlose Prüfung`}>
            <div className="grid gap-10">
                <Card className="max-w-[44rem] gap-6 p-6">
                    <Field hint={<Trans>Die Adresse oder nur der Host, mit oder ohne www. Eine Unterseite gilt als dieselbe Website.</Trans>} id="check-host" label={t`Website`}>
                        <Input aria-describedby="check-host-hint" id="check-host" maxLength={2048} onChange={(event) => setHost(event.target.value)} placeholder="beispiel.de" value={host} />
                    </Field>
                    <div className="flex flex-wrap gap-2">
                        <Button className="max-w-full" disabled={busy || host.trim() === ""} onClick={() => void run("remove", () => remove({ host }))} size="sm" variant="outline">
                            <Trans>Ergebnisse löschen</Trans>
                        </Button>
                        <Button className="max-w-full" disabled={busy || host.trim() === ""} onClick={() => void run("block", () => block({ host }))} size="sm">
                            <Trans>Sperren und Ergebnisse löschen</Trans>
                        </Button>
                        <Button className="max-w-full" disabled={busy || host.trim() === ""} onClick={() => void run("unblock", () => unblock({ host }))} size="sm" variant="outline">
                            <Trans>Sperre aufheben</Trans>
                        </Button>
                    </div>
                    <p className="text-body-sm empty:sr-only" role="status">
                        {done === undefined ? undefined : <Outcome {...done} />}
                    </p>
                    <Failure>{failure}</Failure>
                </Card>
                <section aria-labelledby="check-recent" className="grid gap-4">
                    <h2 className="font-title text-title font-semibold" id="check-recent">
                        <Trans>Zuletzt geprüfte Websites</Trans>
                    </h2>
                    <RecentChecks version={changes} />
                    <p className="text-body-sm text-muted-foreground max-w-[44rem]">
                        <Trans>Eine Website steht hier, solange ihr Ergebnis gespeichert ist, höchstens sieben Tage. Eine Prüfung, die ein gespeichertes Ergebnis zeigt, kommt nicht dazu. Wer geprüft hat, ist nicht bekannt.</Trans>
                    </p>
                </section>
            </div>
        </AdminPage>
    );
};
