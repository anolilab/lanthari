import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { PageLink } from "~/components/pages/page-link";
import { PublicPage } from "~/components/landing/public-page";
import { ReportView } from "~/components/report/report-view";
import { buttonVariants } from "~/components/ui/button-variants";
import { SAMPLE_REPORT, SAMPLE_SITE_ADDRESS, SAMPLE_SITE_NAME } from "~/content/sample-report";

const EXAMPLE_REPORT_TITLE = msg`Beispielbericht`;
export const EXAMPLE_REPORT_INTRO = msg`So sieht der Bericht zu einer Prüfung aus. Zu jedem Punkt stehen Beobachtung, Grundlage und Empfehlung, dazu, was nicht geprüft werden konnte.`;

export function ExampleReportPage(): ReactNode {
    const { i18n } = useLingui();

    return (
        <PublicPage intro={i18n._(EXAMPLE_REPORT_INTRO)} title={i18n._(EXAMPLE_REPORT_TITLE)}>
            {i18n.locale === "de" ? undefined : (
                <p className="border-foreground text-body-sm rounded-md border p-4" role="note">
                    <Trans>
                        <strong>Hinweis:</strong> Die Beobachtungen im Beispielbericht gibt es nur auf Deutsch.
                    </Trans>
                </p>
            )}
            <p className="border-foreground text-body-sm rounded-md border border-dashed p-4" role="note">
                <Trans>
                    <strong>Beispiel.</strong> Die Seite <span className="font-mono">{SAMPLE_SITE_ADDRESS}</span>, ihre Beobachtungen und alle Zahlen in diesem
                    Bericht sind erfunden. Echte Berichte haben denselben Aufbau.
                </Trans>
            </p>
            <div className="[&_article_p]:max-w-none">{SAMPLE_REPORT ? <ReportView report={SAMPLE_REPORT} siteName={SAMPLE_SITE_NAME} /> : undefined}</div>
            <div className="flex flex-wrap items-center gap-4">
                <PageLink className={buttonVariants()} page="check">
                    <Trans>Eigene Website prüfen</Trans>
                </PageLink>
                <PageLink className="text-link underline underline-offset-[0.2em]" page="ruleset-changes">
                    <Trans>Änderungen am Regelwerk</Trans>
                </PageLink>
            </div>
        </PublicPage>
    );
}
