import type { I18n } from "@lingui/core";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { usePaginatedQuery, useQuery } from "@lunora/react";
import type { SubscriptionError } from "@lunora/react";
import { useState } from "react";
import type { ReactNode } from "react";

import { api } from "../../../lunora/_generated/api";
import { PLANS } from "../../../lunora/plans";
import type { AdminSubscriptionRow } from "../../../lunora/saas-ui/core";
import { SeverityMark } from "~/components/app/marks";
import type { Severity } from "~/components/app/marks";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { subscriptionStateLabel } from "~/lib/admin";
import { formatDate } from "~/lib/dates";
import { endsOn, renewsOn } from "~/lib/intl/messages";
import { AdminPage, Facts, ListLoading, RowButton } from "./admin-page";
import { BODY, CELL, HEAD, LABEL, PILL, ROW, TABLE, WIDE } from "./cards";

/** Subscriptions per page. */
const PAGE = 50;

/** The subscription's own key: the provider's ids are unique only within the provider. */
const keyOf = (row: Pick<AdminSubscriptionRow, "provider" | "providerSubscriptionId">): string => `${row.provider}:${row.providerSubscriptionId}`;

/** What a state adds to its word, as a shape: a late payment and a pause have one, the quiet states none. */
const STATE_MARK: Record<string, Severity | undefined> = { past_due: "mittel", paused: "pause" };

/** The plan a subscription bills, by the catalog's name; a price the catalog does not list is shown as its id. */
const billedPlanName = (row: Pick<AdminSubscriptionRow, "priceId" | "priceIds">): string => {
    const billed = new Set(row.priceIds ?? [row.priceId]);
    // The primary price first: an add-on listed before its base plan must not name the row.
    const plan = PLANS.find((candidate) => candidate.priceId === row.priceId) ?? PLANS.find((candidate) => candidate.priceId !== undefined && billed.has(candidate.priceId));

    return plan?.name ?? row.priceId;
};

type BilledRow = AdminSubscriptionRow & { organization?: { name: string } | undefined };

/** When the subscription renews or ends; nothing for a cancelled one or one without a date. */
const termOf = (row: BilledRow, i18n: I18n): string | undefined => {
    if (row.state === "canceled" || row.currentPeriodEnd === undefined) {
        return undefined;
    }

    const day = formatDate(row.currentPeriodEnd, i18n);

    return row.cancelAtPeriodEnd ? endsOn(i18n, day) : renewsOn(i18n, day);
};

const State = ({ row }: { row: BilledRow }): ReactNode => {
    const { i18n } = useLingui();
    const mark = STATE_MARK[row.state];

    return (
        <Badge className={PILL}>
            {mark ? <SeverityMark level={mark} /> : undefined}
            {subscriptionStateLabel(row.state, i18n)}
        </Badge>
    );
};

const SubscriptionTable = ({ caption, onOpen, openKey, rows }: { caption: string; onOpen: (key: string) => void; openKey: string | undefined; rows: ReadonlyArray<BilledRow> }): ReactNode => {
    const { i18n, t } = useLingui();

    return (
        <Table className={TABLE}>
            <caption className="sr-only">{caption}</caption>
            <TableHeader className={HEAD}>
                <TableRow>
                    <TableHead>
                        <Trans>Organisation</Trans>
                    </TableHead>
                    <TableHead>
                        <Trans>Plan</Trans>
                    </TableHead>
                    <TableHead>
                        <Trans>Status</Trans>
                    </TableHead>
                    <TableHead>
                        <Trans>Plätze</Trans>
                    </TableHead>
                    <TableHead>
                        <Trans>Laufzeit</Trans>
                    </TableHead>
                </TableRow>
            </TableHeader>
            <TableBody className={BODY}>
                {rows.map((row) => (
                    <TableRow className={ROW} key={keyOf(row)}>
                        <TableCell className={`${CELL} ${WIDE} whitespace-normal`}>
                            <RowButton id={keyOf(row)} onOpen={() => onOpen(keyOf(row))} open={openKey === keyOf(row)}>
                                {row.organization?.name ?? row.referenceId}
                            </RowButton>
                        </TableCell>
                        <TableCell className={`${CELL} ${LABEL}`} data-label={t`Plan`}>
                            {billedPlanName(row)}
                        </TableCell>
                        <TableCell className={`${CELL} ${LABEL}`} data-label={t`Status`}>
                            <State row={row} />
                        </TableCell>
                        <TableCell className={`${CELL} ${LABEL} tabular-nums`} data-label={t`Plätze`}>
                            {i18n.number(row.quantity)}
                        </TableCell>
                        <TableCell className={`${CELL} ${LABEL}`} data-label={t`Laufzeit`}>
                            {termOf(row, i18n) ?? <span className="text-muted-foreground">–</span>}
                        </TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
};

/**
 * Every tenant's subscription: the ones whose payment is overdue first, in a section of their own whatever page they would
 * fall on, then the rest, newest first, 50 to a load. Read-only: a subscription changes at the payment provider or on the
 * tenant's own billing page, and the webhook brings it back here.
 */
export const AdminSubscriptions = ({ onFailure }: { onFailure: (failure: SubscriptionError) => void }): ReactNode => {
    const { i18n, t } = useLingui();
    const [openKey, setOpenKey] = useState<string>();
    // No `shardKey`: the billing tables live on the root shard.
    const subscriptions = usePaginatedQuery(api.payment.adminSubscriptions, {}, { initialNumItems: PAGE, onError: onFailure });
    const pastDue = useQuery(api.payment.adminPastDueSubscriptions, {}, { onError: onFailure });
    const overdue = new Set((pastDue?.rows ?? []).map((row) => keyOf(row)));
    // A past-due subscription on a loaded page is already above, not repeated below.
    const rest = subscriptions.results.filter((row) => !overdue.has(keyOf(row)));
    const more = subscriptions.status === "CanLoadMore" || subscriptions.status === "LoadingMore";
    const chosen = [...(pastDue?.rows ?? []), ...rest].find((row) => keyOf(row) === openKey);

    return (
        <AdminPage
            details={
                chosen && {
                    body: (
                        <>
                            <Facts
                                items={[
                                    { label: <Trans>Plan</Trans>, value: billedPlanName(chosen) },
                                    { label: <Trans>Status</Trans>, value: <State row={chosen} /> },
                                    { label: <Trans>Plätze</Trans>, value: i18n.number(chosen.quantity) },
                                    { label: <Trans>Laufzeit</Trans>, value: termOf(chosen, i18n) },
                                ]}
                            />
                            <Facts
                                items={[
                                    { label: <Trans>Anbieter</Trans>, value: chosen.provider },
                                    { label: <Trans>Abo-Nummer</Trans>, mono: true, value: chosen.providerSubscriptionId },
                                    { label: <Trans>Organisation</Trans>, mono: true, value: chosen.referenceId },
                                ]}
                            />
                            <p className="py-6 text-body-sm text-muted-foreground">
                                <Trans>Ein Abo ändert sich beim Zahlungsanbieter oder auf der Abrechnungsseite der Organisation.</Trans>
                            </p>
                        </>
                    ),
                    id: keyOf(chosen),
                    title: chosen.organization?.name ?? chosen.referenceId,
                }
            }
            onClose={() => setOpenKey(undefined)}
            subtitle={<Trans>Das neueste zuerst</Trans>}
            title={t`Abos`}
        >
            <div className="grid gap-6">
                {/* A late payment stands above the list; without one there is nothing to show. */}
                {pastDue && (pastDue.rows.length > 0 || pastDue.more) ? (
                    <Card className="gap-0 py-0">
                        <div className="border-b p-4">
                            <h2 className="font-title text-title font-semibold">
                                <Trans>Zahlung überfällig</Trans>
                            </h2>
                            <p className="mt-1 text-body-sm text-muted-foreground">
                                <Plural one="# Abo, bei dem die Zahlung aussteht." other="# Abos, bei denen die Zahlung aussteht." value={pastDue.rows.length} />
                                {pastDue.more ? (
                                    <>
                                        {" "}
                                        <Trans>Es gibt weitere, die hier nicht mehr aufgeführt sind.</Trans>
                                    </>
                                ) : undefined}
                            </p>
                        </div>
                        <SubscriptionTable caption={t`Abos mit überfälliger Zahlung`} onOpen={setOpenKey} openKey={openKey} rows={pastDue.rows} />
                    </Card>
                ) : undefined}
                <Card className="gap-0 py-0">
                    {/* Until both reads are there, a late payment could still move out of this list. */}
                    {subscriptions.status === "LoadingFirstPage" || pastDue === undefined ? (
                        <ListLoading />
                    ) : rest.length === 0 ? (
                        <p className="p-6 text-muted-foreground">{overdue.size > 0 ? <Trans>Es gibt keine weiteren Abos.</Trans> : <Trans>Es gibt noch keine Abos.</Trans>}</p>
                    ) : (
                        <SubscriptionTable caption={t`Alle Abos`} onOpen={setOpenKey} openKey={openKey} rows={rest} />
                    )}
                    {more ? (
                        <div className="border-t p-4">
                            <Button
                                disabled={subscriptions.status === "LoadingMore"}
                                onClick={() => {
                                    subscriptions.loadMore(PAGE);
                                }}
                                variant="outline"
                            >
                                <Trans>Mehr laden</Trans>
                            </Button>
                        </div>
                    ) : undefined}
                </Card>
            </div>
        </AdminPage>
    );
};
