import { Trans, useLingui } from "@lingui/react/macro";
import type { SubscriptionError } from "@lunora/react";
import { useAction, useQuery } from "@lunora/react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import { api } from "../../../lunora/_generated/api";
import type { AssistantOverview } from "../../../lunora/assistants";
import { Card } from "~/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { FAMILY_LABEL, figureRange, METRIC_LABEL, sumMetrics } from "~/lib/admin-figures";
import { errorMessage } from "~/lib/errors";
import { AdminPage, Failure, ListLoading } from "./admin-page";
import { BODY, CELL, HEAD, LABEL, ROW, TABLE, WIDE } from "./cards";

/** One figure per column, after a first column that names the row. */
const FigureTable = ({ caption, columns, rows }: { caption: string; columns: readonly string[]; rows: readonly { figures: readonly number[]; id: string; name: string }[] }): ReactNode => {
    const { i18n } = useLingui();
    const [first, ...others] = columns;

    return (
        <Card className="p-0">
            <Table className={TABLE}>
                <caption className="sr-only">{caption}</caption>
                <TableHeader className={HEAD}>
                    <TableRow>
                        <TableHead>{first}</TableHead>
                        {others.map((column) => (
                            <TableHead className="text-right whitespace-normal" key={column}>
                                {column}
                            </TableHead>
                        ))}
                    </TableRow>
                </TableHeader>
                <TableBody className={BODY}>
                    {rows.map((row) => (
                        <TableRow className={ROW} key={row.id}>
                            <TableCell className={`${CELL} ${WIDE} font-semibold whitespace-normal`}>{row.name}</TableCell>
                            {others.map((column, index) => (
                                <TableCell className={`${CELL} ${LABEL} tabular-nums @min-[40rem]:text-right`} data-label={column} key={column}>
                                    {i18n.number(row.figures[index] ?? 0)}
                                </TableCell>
                            ))}
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </Card>
    );
};

const Assistants = ({ overview }: { overview: AssistantOverview }): ReactNode => {
    const { i18n, t } = useLingui();
    const { capped, tokens } = overview;
    const connected = overview.assistants.filter((row) => row.connections > 0).toSorted((a, b) => b.connections - a.connections);

    return (
        <>
            {connected.length === 0 ? (
                <p className="text-body-md">
                    <Trans>Noch hat niemand einen Assistenten verbunden.</Trans>
                </p>
            ) : (
                <FigureTable
                    caption={t`Verbundene Assistenten`}
                    columns={[t`Assistent`, t`Verbindungen`, t`Organisationen`, t`Genutzt in 30 Tagen`]}
                    rows={connected.map(({ connections, family, organizations, used }) => {
                        const label = FAMILY_LABEL[family];

                        return { figures: [connections, organizations, used], id: family, name: typeof label === "string" ? label : i18n._(label) };
                    })}
                />
            )}
            <p className="text-body-sm text-muted-foreground max-w-[44rem]">
                <Trans>Eine Verbindung ist eine Person in einer Organisation, auch wenn sie denselben Assistenten mehrmals verbunden hat.</Trans>{" "}
                <Trans>
                    Persönliche Tokens: {tokens.total} gültig, {tokens.used} in 30 Tagen genutzt.
                </Trans>
                {capped ? (
                    <>
                        {" "}
                        <Trans>Es gibt mehr Einträge, als diese Seite liest. Die Zahlen sind Mindestwerte.</Trans>
                    </>
                ) : undefined}
            </p>
        </>
    );
};

/** The platform's figures: who has connected an AI assistant, and the daily counters of the product's events. */
export const AdminFigures = ({ onFailure }: { onFailure: (failure: SubscriptionError) => void }): ReactNode => {
    const { i18n, t } = useLingui();
    // One moment for the whole visit, so the range of the read does not move while the page is open.
    const [now] = useState(() => Date.now());
    const counters = useQuery(api.metrics.daily, figureRange(now), { onError: onFailure });
    const { call: load } = useAction(api.assistants.adminOverview);
    const [overview, setOverview] = useState<AssistantOverview>();
    const [failure, setFailure] = useState<string>();

    useEffect(() => {
        let shown = true;

        load({})
            .then((result) => {
                if (shown) {
                    setOverview(result);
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
        // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per visit; `load` is a new function on every render
    }, []);

    return (
        <AdminPage subtitle={<Trans>Verbundene Assistenten und was auf der Plattform geschieht</Trans>} title={t`Kennzahlen`}>
            <div className="grid gap-10">
                <section aria-labelledby="figures-assistants" className="grid gap-4">
                    <h2 className="font-title text-title font-semibold" id="figures-assistants">
                        <Trans>Assistenten</Trans>
                    </h2>
                    <Failure>{failure}</Failure>
                    {overview === undefined ? failure === undefined && <ListLoading /> : <Assistants overview={overview} />}
                </section>
                <section aria-labelledby="figures-events" className="grid gap-4">
                    <h2 className="font-title text-title font-semibold" id="figures-events">
                        <Trans>Ereignisse</Trans>
                    </h2>
                    {counters === undefined ? (
                        <ListLoading />
                    ) : (
                        <FigureTable
                            caption={t`Ereignisse`}
                            columns={[t`Ereignis`, t`Letzte 7 Tage`, t`Letzte 30 Tage`, t`30 Tage davor`]}
                            rows={sumMetrics(counters, now).map(({ last30, last7, metric, previous30 }) => ({ figures: [last7, last30, previous30], id: metric, name: i18n._(METRIC_LABEL[metric]) }))}
                        />
                    )}
                    <p className="text-body-sm text-muted-foreground max-w-[44rem]">
                        <Trans>Gezählt wird nur, wie oft etwas an einem Tag geschah, nicht bei wem. Ein Tag geht nach UTC.</Trans>
                    </p>
                </section>
            </div>
        </AdminPage>
    );
};
