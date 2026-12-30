import { Trans, useLingui } from "@lingui/react/macro";
import { useAction, useMutation, useQuery } from "@lunora/react";
import type { SubscriptionError } from "@lunora/react";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { api } from "../../../lunora/_generated/api";
import type { PartnerRow } from "../../../lunora/referrals";
import { Field } from "~/components/app/field";
import { SeverityMark } from "~/components/app/marks";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { OptionSelect } from "~/components/ui/option-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { errorMessage } from "~/lib/errors";
import { euro, partnerMonthLabel, partnerPayTitle } from "~/lib/intl/messages";
import { AdminPage, DetailsSection, Facts, Failure, ListLoading, RowButton } from "./admin-page";
import { BODY, CELL, HEAD, LABEL, PILL, ROW, TABLE, WIDE } from "./cards";

/** The last twelve months, newest first, as `YYYY-MM` in UTC: the months a payout list is made for. */
const recentMonths = (): string[] => {
    const now = new Date();

    return Array.from({ length: 12 }, (_, index) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - index, 1)).toISOString().slice(0, 7));
};

const today = (): string => new Date().toISOString().slice(0, 10);

/**
 * The monthly payout list of the referral programme: per referrer what was earned in the month and what is open, whether it is
 * payable (25 EUR or more; less carries over), and the actions: mark paid with a date and a reference, block, read the payout
 * details, and a CSV of the month. No money moves here: the admin pays by hand.
 */
export const AdminPartners = ({ onFailure }: { onFailure: (failure: SubscriptionError) => void }): ReactNode => {
    const { i18n, t } = useLingui();
    const [month, setMonth] = useState(() => recentMonths()[0] ?? "");
    const list = useQuery(api.referrals.adminPartners, { month }, { onError: onFailure });
    const ids = [...new Set(list?.rows.flatMap((row) => [row.organizationId, ...row.suspects]) ?? [])];
    const names = useQuery(api.referrals.adminNames, { organizationIds: ids }, { onError: onFailure });
    const { call: exportMonth } = useAction(api.referrals.adminExport);
    const { call: screen } = useAction(api.referrals.adminScreen);
    const [failure, setFailure] = useState<string>();
    const [openId, setOpenId] = useState<string>();
    const screened = useRef(new Set<string>());
    const referrers = list?.rows.map((row) => row.organizationId).join(",") ?? "";

    // Compares the listed referrers' referrals with their members, once per list: a suspect shows up in the list (a live query) and is held.
    useEffect(() => {
        if (referrers === "" || screened.current.has(referrers)) {
            return;
        }

        screened.current.add(referrers);
        screen({ organizationIds: referrers.split(",") }).catch(() => {
            screened.current.delete(referrers);
        });
    }, [referrers, screen]);

    const download = async (): Promise<void> => {
        setFailure(undefined);

        try {
            const { csv, filename } = await exportMonth({ month });
            const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
            const link = document.createElement("a");

            link.href = url;
            link.download = filename;
            link.click();
            URL.revokeObjectURL(url);
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    const nameOf = (organizationId: string): string => names?.[organizationId] ?? organizationId;
    const chosen = list?.rows.find((row) => row.organizationId === openId);

    let body: ReactNode;

    if (list === undefined) {
        body = <ListLoading />;
    } else if (list.rows.length === 0) {
        body = (
            <p className="text-muted-foreground p-6">
                <Trans>In diesem Monat ist nichts verdient, und nichts ist offen.</Trans>
            </p>
        );
    } else {
        body = (
            <Table className={TABLE}>
                <caption className="sr-only">
                    <Trans>Partner und ihre Provision</Trans>
                </caption>
                <TableHeader className={HEAD}>
                    <TableRow>
                        <TableHead>
                            <Trans>Partner</Trans>
                        </TableHead>
                        <TableHead>
                            <Trans>Im Monat</Trans>
                        </TableHead>
                        <TableHead>
                            <Trans>Offen</Trans>
                        </TableHead>
                        <TableHead>
                            <Trans>Status</Trans>
                        </TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody className={BODY}>
                    {list.rows.map((row) => (
                        <TableRow className={ROW} key={row.organizationId}>
                            <TableCell className={`${CELL} ${WIDE} whitespace-normal`}>
                                <RowButton id={row.organizationId} onOpen={() => setOpenId(row.organizationId)} open={openId === row.organizationId}>
                                    {nameOf(row.organizationId)}
                                </RowButton>
                            </TableCell>
                            <TableCell className={`${CELL} ${LABEL} tabular-nums`} data-label={t`Im Monat`}>
                                {euro(i18n, row.monthMinor)}
                            </TableCell>
                            <TableCell className={`${CELL} ${LABEL} tabular-nums`} data-label={t`Offen`}>
                                {euro(i18n, row.openMinor)}
                            </TableCell>
                            <TableCell className={`${CELL} ${LABEL} ${WIDE}`} data-label={t`Status`}>
                                <PartnerStatus row={row} />
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        );
    }

    return (
        <AdminPage
            action={
                <Button onClick={() => void download()} variant="outline">
                    <Trans>CSV exportieren</Trans>
                </Button>
            }
            details={
                chosen &&
                list && {
                    body: (
                        // Keyed by the partner: a payout form or payout details of one never show on another.
                        <div key={chosen.organizationId}>
                            <Facts
                                items={[
                                    { label: <Trans>Im Monat</Trans>, value: euro(i18n, chosen.monthMinor) },
                                    { label: <Trans>Offen</Trans>, value: euro(i18n, chosen.openMinor) },
                                    { label: <Trans>Zurückgehalten</Trans>, value: chosen.heldMinor > 0 ? euro(i18n, chosen.heldMinor) : undefined },
                                    { label: <Trans>Auszahlbar</Trans>, value: euro(i18n, chosen.payableMinor) },
                                    { label: <Trans>Ausgezahlt</Trans>, value: euro(i18n, chosen.paidMinor) },
                                ]}
                            />
                            <PartnerNotes minMinor={list.minMinor} row={chosen} />
                            <PartnerActions names={names} row={chosen} />
                        </div>
                    ),
                    id: chosen.organizationId,
                    subtitle: partnerMonthLabel(i18n, month),
                    title: nameOf(chosen.organizationId),
                }
            }
            onClose={() => setOpenId(undefined)}
            subtitle={<Trans>Provisionen und Auszahlungen</Trans>}
            title={t`Partner`}
        >
            <div className="grid gap-4">
                <Failure>{failure}</Failure>
                <Card className="gap-0 py-0">
                    <div className="flex flex-wrap items-center gap-3 border-b p-4">
                        <Label className="font-semibold" htmlFor="admin-partner-month">
                            <Trans>Monat (UTC)</Trans>
                        </Label>
                        <div className="w-56 max-w-full">
                            <OptionSelect id="admin-partner-month" onValueChange={setMonth} value={month}>
                                {recentMonths().map((candidate) => (
                                    <option key={candidate} value={candidate}>
                                        {partnerMonthLabel(i18n, candidate)}
                                    </option>
                                ))}
                            </OptionSelect>
                        </div>
                    </div>
                    {body}
                </Card>
                <p className="max-w-[44rem] text-body-sm text-muted-foreground">
                    <Trans>Provision: 20 % des Netto-Katalogpreises je bezahlter Periode, 12 Monate ab der ersten Zahlung. Ausgezahlt wird von Hand, ab 25 €.</Trans>
                </p>
            </div>
        </AdminPage>
    );
};

/** What a partner's row needs from the admin, the most pressing first: one word in the list, the reason in the details. */
const PartnerStatus = ({ row }: { row: PartnerRow }): ReactNode => {
    if (row.suspects.length > 0 || row.unmatched > 0) {
        return (
            <Badge className={PILL}>
                <SeverityMark level="mittel" />
                <Trans>Prüfung nötig</Trans>
            </Badge>
        );
    }

    if (row.deleted) {
        return (
            <Badge className={PILL}>
                <Trans>Organisation gelöscht</Trans>
            </Badge>
        );
    }

    if (row.blocked) {
        return (
            <Badge className={PILL}>
                <SeverityMark level="pause" />
                <Trans>gesperrt</Trans>
            </Badge>
        );
    }

    return row.payable ? (
        <Badge className={PILL}>
            <Trans>auszahlbar</Trans>
        </Badge>
    ) : (
        <span className="text-muted-foreground">–</span>
    );
};

/** Why an amount is not payable, or needs a look, in sentences. */
const PartnerNotes = ({ minMinor, row }: { minMinor: number; row: PartnerRow }): ReactNode => {
    const { i18n } = useLingui();
    const notes = [
        row.blocked ? <Trans key="blocked">Dieser Partner ist gesperrt und bekommt nichts ausgezahlt.</Trans> : undefined,
        row.deleted ? <Trans key="deleted">Die Organisation ist gelöscht.</Trans> : undefined,
        row.heldMinor > 0 ? <Trans key="held">{euro(i18n, row.heldMinor)} sind zurückgehalten, bis die Prüfung entschieden ist.</Trans> : undefined,
        row.payable || row.payableMinor === 0 ? undefined : row.payableMinor < 0 ? (
            <Trans key="negative">Der Betrag ist negativ und wird mit der nächsten Provision verrechnet.</Trans>
        ) : row.payableMinor < minMinor ? (
            <Trans key="small">Der Betrag liegt unter {euro(i18n, minMinor)} und wird übertragen.</Trans>
        ) : undefined,
        row.unmatched > 0 ? <Trans key="unmatched">{row.unmatched} Erstattung(en) ohne Zuordnung, bitte prüfen</Trans> : undefined,
    ].filter((note) => note !== undefined);

    return notes.length === 0 ? undefined : (
        <ul className="text-body-sm grid gap-2 border-b py-6">
            {notes.map((note) => (
                <li key={note.key}>{note}</li>
            ))}
        </ul>
    );
};

/** A referral that shares an address with a member of its referrer: the commission is held until the admin clears it or blocks it. */
const Suspect = ({ name, onFailure, referredId }: { name: string; onFailure: (text: string | undefined) => void; referredId: string }): ReactNode => {
    const { i18n } = useLingui();
    const { mutate: review, pending } = useMutation(api.referrals.adminReview);

    const decide = async (decision: "block" | "clear"): Promise<void> => {
        onFailure(undefined);

        try {
            await review({ decision, referredId });
        } catch (error) {
            onFailure(errorMessage(error, i18n));
        }
    };

    return (
        <div className="text-body-sm grid gap-3 border p-4">
            <p>
                <Trans>Prüfung nötig: {name} teilt eine E-Mail-Adresse mit einem Mitglied des Partners. Die Provision ist zurückgehalten.</Trans>
            </p>
            <div className="flex flex-wrap gap-2">
                <Button disabled={pending} onClick={() => void decide("clear")} size="sm" variant="outline">
                    <Trans>Provision freigeben</Trans>
                </Button>
                <Button disabled={pending} onClick={() => void decide("block")} size="sm" variant="outline">
                    <Trans>Ausschließen</Trans>
                </Button>
            </div>
        </div>
    );
};

// react-doctor-disable-next-line react-doctor/no-high-complexity-react-function -- one action row whose branches are the plain states of a single payout form
const PartnerActions = ({ names, row }: { names: Record<string, string> | undefined; row: PartnerRow }): ReactNode => {
    const { i18n, t } = useLingui();
    const { mutate: markPaid, pending: paying } = useMutation(api.referrals.adminMarkPaid);
    const { mutate: block, pending: blocking } = useMutation(api.referrals.adminBlock);
    const { call: readDetails } = useAction(api.referrals.adminPayoutDetails);
    const [form, setForm] = useState<{ date: string; reference: string }>();
    const [details, setDetails] = useState<{ holder: string; iban: string; vatId?: string } | { unreadable: true } | null>();
    const [failure, setFailure] = useState<string>();

    const run = async (change: () => Promise<unknown>): Promise<void> => {
        setFailure(undefined);

        try {
            await change();
        } catch (error) {
            setFailure((error as { code?: string }).code === "CONFLICT" ? t`Der offene Betrag hat sich geändert. Die Liste ist neu geladen.` : errorMessage(error, i18n));
        }
    };

    return (
        <DetailsSection title={<Trans>Aktionen</Trans>}>
            <div className="grid justify-items-start gap-2">
                <Button disabled={!row.payable || paying} onClick={() => setForm({ date: today(), reference: "" })} size="sm" variant="outline">
                    <Trans>Als ausgezahlt markieren</Trans>
                </Button>
                <Button disabled={!row.hasDetails} onClick={() => void run(async () => setDetails(await readDetails({ organizationId: row.organizationId })))} size="sm" variant="outline">
                    <Trans>Auszahlungsdaten</Trans>
                </Button>
                {row.detailsUnreadable ? (
                    <span className="text-body-sm text-destructive self-center font-semibold">
                        <Trans>Angaben nicht lesbar</Trans>
                    </span>
                ) : undefined}
                <Button disabled={blocking} onClick={() => void run(() => block({ blocked: !row.blocked, organizationId: row.organizationId }))} size="sm" variant="outline">
                    {row.blocked ? <Trans>Freigeben</Trans> : <Trans>Sperren</Trans>}
                </Button>
            </div>
            {row.suspects.map((referredId) => (
                <Suspect key={referredId} name={names?.[referredId] ?? referredId} onFailure={setFailure} referredId={referredId} />
            ))}
            {form === undefined ? undefined : (
                // react-doctor-disable-next-line react-doctor/no-prevent-default -- an admin-only action in a client-rendered dialog; a native post has no endpoint to go to
                <form
                    className="grid gap-3 border p-4"
                    onSubmit={(event) => {
                        event.preventDefault();
                        void run(async () => {
                            await markPaid({ amountMinor: row.payableMinor, organizationId: row.organizationId, paidAt: Date.parse(`${form.date}T12:00:00Z`), reference: form.reference });
                            setForm(undefined);
                        });
                    }}
                >
                    <p className="text-body-sm font-semibold">{partnerPayTitle(i18n, euro(i18n, row.payableMinor))}</p>
                    <Field id={`ref-${row.organizationId}`} label={t`Bankreferenz`}>
                        <Input id={`ref-${row.organizationId}`} maxLength={120} onChange={(event) => setForm({ ...form, reference: event.target.value })} required value={form.reference} />
                    </Field>
                    <Field id={`date-${row.organizationId}`} label={t`Datum`}>
                        <Input id={`date-${row.organizationId}`} max={today()} onChange={(event) => setForm({ ...form, date: event.target.value })} required type="date" value={form.date} />
                    </Field>
                    <div className="flex gap-2">
                        <Button disabled={paying || form.reference.trim() === ""} size="sm" type="submit">
                            <Trans>Bestätigen</Trans>
                        </Button>
                        <Button onClick={() => setForm(undefined)} size="sm" type="button" variant="outline">
                            <Trans>Abbrechen</Trans>
                        </Button>
                    </div>
                </form>
            )}
            {details === undefined ? undefined : (
                <dl className="text-body-sm grid gap-2 border p-4">
                    {details === null ? (
                        <p>
                            <Trans>Keine Daten gespeichert.</Trans>
                        </p>
                    ) : "unreadable" in details ? (
                        <p className="text-destructive font-semibold">
                            <Trans>Angaben nicht lesbar</Trans>
                        </p>
                    ) : (
                        <>
                            <div>
                                <dt className="text-caption text-muted-foreground">
                                    <Trans>Kontoinhaber</Trans>
                                </dt>
                                <dd>{details.holder}</dd>
                            </div>
                            <div>
                                <dt className="text-caption text-muted-foreground">
                                    <Trans>IBAN</Trans>
                                </dt>
                                <dd className="font-mono [overflow-wrap:anywhere]">{details.iban}</dd>
                            </div>
                            {details.vatId === undefined ? undefined : (
                                <div>
                                    <dt className="text-caption text-muted-foreground">
                                        <Trans>USt-IdNr.</Trans>
                                    </dt>
                                    <dd>{details.vatId}</dd>
                                </div>
                            )}
                        </>
                    )}
                </dl>
            )}
            <Failure>{failure}</Failure>
        </DetailsSection>
    );
};
