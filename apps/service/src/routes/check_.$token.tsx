import { msg } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useLocation } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

import { readReport } from "../../lunora/lib/report";
import type { ReportView as Report } from "../../lunora/lib/report";
import { PageLink } from "~/components/pages/page-link";
import { OPERATOR_EMAIL } from "~/brand";
import { HEADLINE, PAD, PageSheet } from "~/components/landing/page-sheet";
import { PublicFrame } from "~/components/landing/public-frame";
import { MonitorOffer } from "~/components/report/monitor-offer";
import { ReportView } from "~/components/report/report-view";
import { SnapshotLink, useMoment } from "~/components/report/snapshot-link";
import { buttonVariants } from "~/components/ui/button-variants";
import { Card } from "~/components/ui/card";
import { NOINDEX_NOFOLLOW } from "~/lib/seo";
import { cn } from "~/lib/utils";

// A `/check_` file name keeps this page beside the check page, not inside it: the check page has no outlet.
export const Route = createFileRoute("/check_/$token")({
    component: StoredCheck,
    head: ({ match }) => ({ meta: [NOINDEX_NOFOLLOW, { title: match.context.i18n._(msg`Ergebnis einer Prüfung`) }] }),
});

interface Stored {
    checkedAt: number;
    expiresAt: number;
    host: string;
    locale: "de" | "en";
    report: Report;
}

/**
 * The stored result a link names, or "gone" for an unknown, a malformed and an expired link alike: the server gives all three a 404. Any other failure (no
 * network, a server error) throws, so the page says to try again rather than that the link is dead.
 */
export const fetchStored = async (token: string): Promise<Stored | "gone"> => {
    const response = await fetch(`/api/check/${encodeURIComponent(token)}`);

    if (response.status === 404) {
        return "gone";
    }

    if (!response.ok) {
        throw new Error(`the stored check answered ${String(response.status)}`);
    }

    const body = (await response.json()) as { checkedAt?: number; expiresAt?: number; locale?: string; origin?: string; report?: unknown };
    const report = body.report ? readReport(JSON.stringify(body.report)) : undefined;

    return report && body.origin && typeof body.checkedAt === "number" && typeof body.expiresAt === "number"
        ? { checkedAt: body.checkedAt, expiresAt: body.expiresAt, host: new URL(body.origin).hostname, locale: body.locale === "en" ? "en" : "de", report }
        : "gone";
};

const Sheet = ({ children }: { children: ReactNode }): ReactNode => (
    <PublicFrame>
        <PageSheet className={cn(PAD, "py-12 min-[900px]:py-14")}>
            <div className="grid gap-8">{children}</div>
        </PageSheet>
    </PublicFrame>
);

/** The page's title. The visitor who ran the check waited a minute or two on another page: focus goes to it, so a screen reader hears that the result is there. */
const ResultHeading = ({ children, focus }: { children: ReactNode; focus: boolean }): ReactNode => {
    const heading = useRef<HTMLHeadingElement>(null);

    useEffect(() => {
        if (focus) {
            heading.current?.focus();
        }
    }, [focus]);

    return (
        <h1 className={cn(HEADLINE, "focus-visible:outline-none")} ref={heading} tabIndex={-1}>
            {children}
        </h1>
    );
};

function StoredCheck() {
    const { token } = Route.useParams();
    const own = useLocation({ select: (location) => location.state.ownCheck });
    const moment = useMoment();
    const { data: state, isError } = useQuery({ queryFn: () => fetchStored(token), queryKey: ["stored-check", token], retry: false });

    if (state === undefined && isError) {
        return (
            <Sheet>
                <h1 className={HEADLINE}>
                    <Trans>Das Ergebnis lässt sich gerade nicht laden</Trans>
                </h1>
                <p className="text-muted-foreground">
                    <Trans>Der Link ist vermutlich in Ordnung. Lade die Seite in ein paar Minuten noch einmal.</Trans>
                </p>
            </Sheet>
        );
    }

    if (state === undefined) {
        return (
            <Sheet>
                <p aria-busy="true" role="status">
                    <Trans>Ergebnis wird geladen …</Trans>
                </p>
            </Sheet>
        );
    }

    if (state === "gone") {
        return (
            <Sheet>
                <h1 className={HEADLINE}>
                    <Trans>Dieser Link gilt nicht mehr</Trans>
                </h1>
                <p className="text-muted-foreground">
                    <Trans>Das Ergebnis einer kostenlosen Prüfung ist nur begrenzte Zeit abrufbar. Prüfe die Website noch einmal oder bitte die Person, die dir den Link geschickt hat, um einen neuen.</Trans>
                </p>
                <div>
                    <PageLink className={buttonVariants()} page="check">
                        <Trans>Website prüfen</Trans>
                    </PageLink>
                </div>
            </Sheet>
        );
    }

    const { host } = state;
    const checkedAt = moment(state.checkedAt);
    const validUntil = moment(state.expiresAt);

    return (
        <Sheet>
            <section className="grid gap-3">
                <ResultHeading focus={own !== undefined}>
                    <Trans>Ergebnis der Prüfung von {host}</Trans>
                </ResultHeading>
                <p className="text-muted-foreground" data-snapshot-note="">
                    <Trans>
                        Stand: {checkedAt}. Das ist eine automatische Momentaufnahme der öffentlich erreichbaren Seiten, keine rechtliche Beurteilung. Automatische Prüfungen können Befunde übersehen oder melden, die bei näherer Prüfung nicht zutreffen, etwa weil eine Seite nicht erreichbar war. Die Website kann sich seitdem geändert haben. Dieser Link gilt bis {validUntil}.
                    </Trans>
                </p>
                <p className="text-muted-foreground" data-snapshot-notice="">
                    <Trans>
                        Fehler in diesem Ergebnis oder Daten, die entfernt werden sollen? Schreib an <a className="underline underline-offset-2" href={`mailto:${OPERATOR_EMAIL}`}>{OPERATOR_EMAIL}</a>.
                    </Trans>
                </p>
            </section>
            {/* Before the report, which is long: the visitor who ran the check finds the link to send without scrolling to the end. */}
            {own === undefined ? undefined : <SnapshotLink checkedAt={state.checkedAt} expiresAt={state.expiresAt} reused={own.reused} token={token} />}
            {/* The report is in the language the visitor asked it in, which may not be the page's. */}
            <div lang={state.locale}>
                <ReportView report={state.report} siteName={host} />
            </div>
            {own === undefined ? (
                <Card className="items-start gap-3 px-6 py-6 print:hidden">
                    <p className="font-semibold">
                        <Trans>Eine eigene Website prüfen?</Trans>
                    </p>
                    <p className="text-muted-foreground">
                        <Trans>Die Prüfung ist kostenlos und braucht kein Konto.</Trans>
                    </p>
                    <div>
                        <PageLink className={buttonVariants()} page="check">
                            <Trans>Website prüfen</Trans>
                        </PageLink>
                    </div>
                </Card>
            ) : (
                <MonitorOffer host={host} />
            )}
        </Sheet>
    );
}
