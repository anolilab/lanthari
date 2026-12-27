import { Trans, useLingui } from "@lingui/react/macro";
import { createFileRoute, Link } from "@tanstack/react-router";

import { SeverityMark } from "~/components/app/marks";
import { ClientEnded } from "~/components/app/client-shell";
import { useClientData } from "~/components/app/client-data";
import { Card, CardContent } from "~/components/ui/card";
import { SEVERITY, severityWord } from "~/lib/severity-word";
import { formatWhen } from "~/lib/site-row";
import { checkedAt } from "~/lib/intl/messages";

export const Route = createFileRoute("/_app/client/")({
    component: ClientHome,
});

function ClientHome() {
    const { ended, ready, sites } = useClientData();
    const { i18n, t } = useLingui();

    if (ended) {
        return <ClientEnded />;
    }

    return (
        <>
            <header className="grid gap-1">
                <h1 className="font-display text-[1.75rem] leading-[1.15] font-medium tracking-display text-balance">
                    <Trans>Deine Websites</Trans>
                </h1>
                <p className="text-body-sm text-muted-foreground">
                    <Trans>Hier siehst du, was die letzte Prüfung gefunden hat, und wie sich das über die Zeit ändert.</Trans>
                </p>
            </header>
            <Card aria-label={t`Liste der Websites`} className="gap-0 border-t-2 border-t-foreground py-0" role="region">
                {!ready ? (
                    <CardContent aria-busy="true" className="px-6 py-10 text-muted-foreground">
                        <Trans>Websites werden geladen …</Trans>
                    </CardContent>
                ) : sites.length === 0 ? (
                    <CardContent className="grid justify-items-start gap-2 px-6 py-10">
                        <p className="font-semibold">
                            <Trans>Noch keine Website freigegeben.</Trans>
                        </p>
                        <p className="text-muted-foreground">
                            <Trans>Sobald die Agentur dir eine Website freigibt, erscheint sie hier.</Trans>
                        </p>
                    </CardContent>
                ) : (
                    <CardContent className="p-0">
                        <ul className="divide-y">
                            {sites.map((site) => (
                                <li key={site.siteId}>
                                    <Link
                                        className="grid min-h-11 gap-1 px-6 py-4 [@media(hover:hover)]:hover:bg-muted"
                                        params={{ siteId: site.siteId }}
                                        search={{ run: undefined }}
                                        to="/client/$siteId"
                                    >
                                        <span className="font-semibold">{site.name}</span>
                                        <span className="text-body-sm text-muted-foreground [overflow-wrap:anywhere]">{site.host}</span>
                                        {site.lastRun ? (
                                            <span className="flex flex-wrap items-center gap-x-5 gap-y-1 text-body-sm tabular-nums">
                                                <span className="text-muted-foreground">{checkedAt(i18n, formatWhen(site.lastRun.at, i18n))}</span>
                                                {site.lastRun.counts
                                                    ? (["high", "medium", "low"] as const).map((level) => (
                                                          <span className="inline-flex items-center gap-1.5" key={level}>
                                                              <SeverityMark level={SEVERITY[level]} />
                                                              {site.lastRun?.counts?.[level]} {severityWord(i18n, level)}
                                                          </span>
                                                      ))
                                                    : undefined}
                                                {site.lastRun.partial ? (
                                                    <span className="text-muted-foreground">
                                                        <Trans>nicht alles konnte geprüft werden</Trans>
                                                    </span>
                                                ) : undefined}
                                            </span>
                                        ) : (
                                            <span className="text-body-sm text-muted-foreground">
                                                <Trans>Noch keine Prüfung</Trans>
                                            </span>
                                        )}
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </CardContent>
                )}
            </Card>
        </>
    );
}
