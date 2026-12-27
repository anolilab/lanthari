import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import type { ReactNode } from "react";

import type { AdminUserRow } from "../../../lunora/saas-ui/core";
import { isAdminRole, isSuspended, userActions, userLabel } from "../../../lunora/saas-ui/core";
import { Field } from "~/components/app/field";
import { SeverityMark } from "~/components/app/marks";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "~/components/ui/alert-dialog";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { OptionSelect } from "~/components/ui/option-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { formatAdminDate, SUSPENSION_LENGTHS } from "~/lib/admin";
import { banTitle, impersonateTitle, searchLimit, suspendedUntil, unbanTitle, usersRange } from "~/lib/intl/messages";
import { USERS_PAGE, useAdminUsers } from "~/lib/use-admin-users";
import { useDebounced, useNow } from "~/lib/use-debounced";
import { AdminPage, DetailsSection, Facts, ListLoading, ListSearch, RowButton } from "./admin-page";
import { BODY, CELL, HEAD, LABEL, PILL, ROOMY, ROW, TABLE, WIDE } from "./cards";

/** How often the clock the suspensions are read against advances. */
const CLOCK_TICK_MS = 60_000;

/** How long the search box waits for typing to stop. */
const SEARCH_DEBOUNCE_MS = 250;

type Action = "ban" | "impersonate" | "unban";

interface Pending {
    action: Action;
    user: AdminUserRow;
}

const Status = ({ now, user }: { now: number; user: AdminUserRow }): ReactNode => {
    const { i18n } = useLingui();

    if (!isSuspended(user, now)) {
        return (
            <Badge className={PILL}>
                <Trans>aktiv</Trans>
            </Badge>
        );
    }

    const until = user.banExpires === undefined || user.banExpires === null ? undefined : formatAdminDate(user.banExpires, i18n);

    return (
        <>
            <Badge className={PILL}>
                <SeverityMark level="pause" />
                {until === undefined ? <Trans>gesperrt</Trans> : suspendedUntil(i18n, until)}
            </Badge>
            {user.banReason ? <span className="mt-1 block text-caption text-muted-foreground [overflow-wrap:anywhere]">{user.banReason}</span> : undefined}
        </>
    );
};

/** What may be done to one person: each action asks first, in a dialog. Nothing while the viewer is not known, and nothing to oneself. */
const UserActions = ({ now, onChoose, user, viewerId }: { now: number; onChoose: (pending: Pending) => void; user: AdminUserRow; viewerId: string | undefined }): ReactNode => {
    if (viewerId === undefined) {
        return undefined;
    }

    const actions = userActions(user, viewerId, now);

    if (!actions.impersonate && !actions.suspend && !actions.unsuspend) {
        return undefined;
    }

    return (
        <DetailsSection title={<Trans>Aktionen</Trans>}>
            <div className="grid justify-items-start gap-2">
                {actions.impersonate ? (
                    <Button onClick={() => onChoose({ action: "impersonate", user })} size="sm" variant="outline">
                        <Trans>Als diese Person anmelden</Trans>
                    </Button>
                ) : undefined}
                {actions.suspend ? (
                    <Button onClick={() => onChoose({ action: "ban", user })} size="sm" variant="outline">
                        <Trans>Sperren</Trans>
                    </Button>
                ) : undefined}
                {actions.unsuspend ? (
                    <Button onClick={() => onChoose({ action: "unban", user })} size="sm" variant="outline">
                        <Trans>Entsperren</Trans>
                    </Button>
                ) : undefined}
            </div>
        </DetailsSection>
    );
};

/**
 * The confirmation for one person and one action. Its own state is the suspension's reason and length and the refusal, if
 * there was one; the dialog stays open on a refusal, so the sentence is read where the click was.
 */
const Confirmation = ({
    onClose,
    onConfirm,
    pending,
}: {
    onClose: () => void;
    onConfirm: (pending: Pending, reason: string, seconds: number | undefined) => Promise<string | undefined>;
    pending: Pending;
}): ReactNode => {
    const { i18n, t } = useLingui();
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<string>();
    const [reason, setReason] = useState("");
    const [length, setLength] = useState(SUSPENSION_LENGTHS[0]?.id ?? "open");
    const name = userLabel(pending.user);
    const { action } = pending;

    const confirm = async (): Promise<void> => {
        setBusy(true);
        setFailure(undefined);

        const problem = await onConfirm(pending, reason, SUSPENSION_LENGTHS.find((entry) => entry.id === length)?.seconds)
            .catch(() => t`Das hat nicht geklappt. Versuche es noch einmal.`)
            .finally(() => setBusy(false));

        if (problem === undefined) {
            onClose();
        } else {
            setFailure(problem);
        }
    };

    let title = unbanTitle(i18n, name);
    let label = t`Entsperren`;
    let description: ReactNode = <Trans>{name} kann sich danach wieder anmelden.</Trans>;

    if (action === "ban") {
        title = banTitle(i18n, name);
        label = t`Sperren`;
        description = <Trans>{name} wird abgemeldet und kann sich nicht mehr anmelden, bis die Sperre endet oder du sie aufhebst.</Trans>;
    } else if (action === "impersonate") {
        title = impersonateTitle(i18n, name);
        label = t`Als diese Person anmelden`;
        description = <Trans>Du siehst die App danach so, wie {name} sie sieht. Über den Hinweis oben kehrst du zu deinem Konto zurück.</Trans>;
    }

    return (
        <AlertDialog
            onOpenChange={(open) => {
                if (!open && !busy) {
                    onClose();
                }
            }}
            open
        >
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{title}</AlertDialogTitle>
                    <AlertDialogDescription>{description}</AlertDialogDescription>
                </AlertDialogHeader>
                {action === "ban" ? (
                    <div className="grid gap-4">
                        <Field id="ban-length" label={t`Dauer`}>
                            <OptionSelect id="ban-length" onValueChange={setLength} value={length}>
                                {SUSPENSION_LENGTHS.map((entry) => (
                                    <option key={entry.id} value={entry.id}>
                                        {i18n._(entry.label)}
                                    </option>
                                ))}
                            </OptionSelect>
                        </Field>
                        <Field hint={<Trans>Steht in der Nutzerliste unter dem Status.</Trans>} id="ban-reason" label={t`Grund (optional)`}>
                            <Input aria-describedby="ban-reason-hint" id="ban-reason" maxLength={200} onChange={(event) => setReason(event.target.value)} value={reason} />
                        </Field>
                    </div>
                ) : undefined}
                {failure ? (
                    <p className="font-semibold text-destructive" role="alert">
                        {failure}
                    </p>
                ) : undefined}
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={busy}>
                        <Trans>Abbrechen</Trans>
                    </AlertDialogCancel>
                    <Button disabled={busy} onClick={() => void confirm()}>
                        {label}
                    </Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
};

const roleName = (user: AdminUserRow): ReactNode => (isAdminRole(user.role) ? <Trans>Plattform-Admin</Trans> : <Trans>Standard</Trans>);

/** Everyone who has an account, searched by e-mail address or name, 25 to a page. */
// react-doctor-disable-next-line react-doctor/no-high-complexity-react-function -- a table page whose branches are the plain loading, empty and row states of one list
export const AdminUsers = ({ onRefused, viewerId }: { onRefused: () => void; viewerId: string | undefined }): ReactNode => {
    const { i18n, t } = useLingui();
    const [query, setQuery] = useState("");
    const search = useDebounced(query, SEARCH_DEBOUNCE_MS);
    const now = useNow(CLOCK_TICK_MS);
    const users = useAdminUsers({ onRefused, search });
    const [pending, setPending] = useState<Pending>();
    const [openId, setOpenId] = useState<string>();
    const { capped, error, page, status, term, total, users: rows } = users.state;
    const chosen = rows?.find((user) => user.id === openId);
    const searching = term !== "";
    const from = page * USERS_PAGE;
    const hasNext = rows !== undefined && total !== undefined && from + rows.length < total;

    const run = async ({ action, user }: Pending, reason: string, seconds: number | undefined): Promise<string | undefined> => {
        if (action === "impersonate") {
            return users.impersonate(user.id);
        }

        return action === "ban" ? users.ban(user.id, reason, seconds) : users.unban(user.id);
    };

    let body: ReactNode;

    if (rows === undefined) {
        body =
            status === "error" ? (
                <div className="grid justify-items-start gap-4 p-6">
                    <p className="font-semibold text-destructive" role="alert">
                        {error}
                    </p>
                    <Button onClick={users.reload} variant="outline">
                        <Trans>Noch einmal laden</Trans>
                    </Button>
                </div>
            ) : (
                <ListLoading />
            );
    } else if (rows.length === 0) {
        body = (
            <p className="p-6 text-muted-foreground">
                {searching ? <Trans>Zu dieser Suche gibt es keine Nutzer.</Trans> : <Trans>Es gibt noch keine Nutzer.</Trans>}
            </p>
        );
    } else {
        body = (
            <Table className={TABLE}>
                <caption className="sr-only">
                    <Trans>Nutzer der Plattform</Trans>
                </caption>
                <TableHeader className={HEAD}>
                    <TableRow>
                        <TableHead>
                            <Trans>Nutzer</Trans>
                        </TableHead>
                        <TableHead>
                            <Trans>Rolle</Trans>
                        </TableHead>
                        <TableHead className={ROOMY}>
                            <Trans>Angelegt</Trans>
                        </TableHead>
                        <TableHead>
                            <Trans>Status</Trans>
                        </TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody className={BODY}>
                    {rows.map((user) => {
                        const name = userLabel(user);

                        return (
                            <TableRow aria-busy={status === "busy"} className={ROW} key={user.id}>
                                <TableCell className={`${CELL} ${WIDE} whitespace-normal`}>
                                    <RowButton id={user.id} onOpen={() => setOpenId(user.id)} open={openId === user.id}>
                                        {name}
                                    </RowButton>
                                    {user.id === viewerId ? (
                                        <>
                                            {" "}
                                            <span className="font-normal text-muted-foreground">
                                                <Trans>(du)</Trans>
                                            </span>
                                        </>
                                    ) : undefined}
                                    {name === user.email ? undefined : <span className="block text-body-sm font-normal text-muted-foreground [overflow-wrap:anywhere]">{user.email}</span>}
                                </TableCell>
                                <TableCell className={`${CELL} ${LABEL}`} data-label={t`Rolle`}>
                                    {roleName(user)}
                                </TableCell>
                                <TableCell className={`p-4 ${ROOMY}`}>
                                    {user.createdAt === undefined ? <span className="text-muted-foreground">–</span> : formatAdminDate(user.createdAt, i18n)}
                                </TableCell>
                                <TableCell className={`${CELL} ${LABEL}`} data-label={t`Status`}>
                                    <Status now={now} user={user} />
                                </TableCell>
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
        );
    }

    return (
        <AdminPage
            details={
                chosen && {
                    body: (
                        <>
                            <Facts
                                items={[
                                    { label: <Trans>Status</Trans>, value: <Status now={now} user={chosen} /> },
                                    { label: <Trans>Rolle</Trans>, value: roleName(chosen) },
                                    { label: <Trans>Angelegt</Trans>, value: chosen.createdAt === undefined ? undefined : formatAdminDate(chosen.createdAt, i18n) },
                                    { label: <Trans>Kennung</Trans>, mono: true, value: chosen.id },
                                ]}
                            />
                            <UserActions now={now} onChoose={setPending} user={chosen} viewerId={viewerId} />
                        </>
                    ),
                    id: chosen.id,
                    subtitle: chosen.email,
                    title: userLabel(chosen),
                }
            }
            onClose={() => setOpenId(undefined)}
            subtitle={<Trans>Alle, die ein Konto haben</Trans>}
            title={t`Nutzer`}
        >
            <Card className="gap-0 py-0">
                <div className="border-b p-4">
                    <ListSearch id="admin-user-search" label={t`Nutzer suchen`} maxLength={100} onChange={(event) => setQuery(event.target.value)} placeholder={t`E-Mail-Adresse oder Name`} value={query} />
                </div>
                {body}
                {rows !== undefined && rows.length > 0 && total !== undefined ? (
                    <div className="grid gap-3 border-t p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <p aria-live="polite" className="text-body-sm text-muted-foreground tabular-nums">
                                {searching ? (
                                    <Plural one="# Treffer" other="# Treffer" value={total} />
                                ) : (
                                    usersRange(i18n, from + 1, from + rows.length, total)
                                )}
                                {searching && total > USERS_PAGE ? <> · {usersRange(i18n, from + 1, from + rows.length, total)}</> : undefined}
                            </p>
                            <div className="flex gap-2">
                                <Button disabled={page === 0 || status === "busy"} onClick={users.previous} variant="outline">
                                    <Trans>Zurück</Trans>
                                </Button>
                                <Button disabled={!hasNext || status === "busy"} onClick={users.next} variant="outline">
                                    <Trans>Weiter</Trans>
                                </Button>
                            </div>
                        </div>
                        {searching && capped ? <p className="text-body-sm text-muted-foreground">{searchLimit(i18n)}</p> : undefined}
                        {status === "error" && error ? (
                            <p className="font-semibold text-destructive" role="alert">
                                {error}
                            </p>
                        ) : undefined}
                    </div>
                ) : undefined}
                {pending ? (
                    <Confirmation
                        onClose={() => setPending(undefined)}
                        onConfirm={run}
                        pending={pending}
                    />
                ) : undefined}
            </Card>
        </AdminPage>
    );
};
