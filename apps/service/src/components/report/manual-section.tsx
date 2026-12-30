import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import type { ManualSummary } from "../../../lunora/lib/manual-checks";
import { Badge } from "~/components/ui/badge";
import { formatDate } from "~/lib/dates";
import { manualDueSince, manualFailedLine, manualLastTested, manualProgress } from "~/lib/intl/messages";
import { dueAt } from "../../../lunora/lib/manual-checks";

/**
 * The manual part of the coverage: how many of the criteria without an automated rule were tested by hand, when, and the ones
 * that failed. Kept apart from the findings on purpose: a failed criterion is a person's statement, marked "manuell", and is
 * never part of the engine's counts above. It shows the results as they stand today, not as they stood when the check ran: a
 * result is replaced when its criterion is tested again, so the block says so in its heading.
 */
export const ManualSection = ({ summary }: { summary: ManualSummary }): ReactNode => {
    const { i18n } = useLingui();
    const locale = i18n.locale === "en" ? "en" : "de";

    return (
        <section aria-labelledby="manual-h" className="grid gap-2 rounded-md border p-4 print:break-inside-avoid">
            <h3 className="font-semibold" id="manual-h">
                <Trans>Von Hand geprüft, Stand heute</Trans>
            </h3>
            <p className="text-body-sm">
                {manualProgress(i18n, summary.tested, summary.total)}
                {summary.lastTestedAt === undefined ? undefined : <>, {manualLastTested(i18n, formatDate(summary.lastTestedAt, i18n))}</>}. <Trans>Diese Ergebnisse sind nicht in den Zahlen der automatischen Prüfung enthalten.</Trans>
            </p>
            {summary.due > 0 ? (
                <p className="text-body-sm text-muted-foreground">
                    <Plural one="# Ergebnis ist älter als zwölf Monate und sollte wieder geprüft werden." other="# Ergebnisse sind älter als zwölf Monate und sollten wieder geprüft werden." value={summary.due} />
                </p>
            ) : undefined}
            {summary.failed.length > 0 ? (
                <ul className="grid gap-1 text-body-sm">
                    {summary.failed.map(({ criterion, due, testedAt }) => (
                        <li className="flex flex-wrap items-center gap-2" key={criterion.id}>
                            <Badge variant="new">
                                <Trans>manuell</Trans>
                            </Badge>
                            <span>{manualFailedLine(i18n, criterion.id, criterion[locale].title, criterion.level)}</span>
                            {due ? <span className="text-muted-foreground">{manualDueSince(i18n, formatDate(dueAt(testedAt), i18n))}</span> : undefined}
                        </li>
                    ))}
                </ul>
            ) : undefined}
        </section>
    );
};
