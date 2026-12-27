import { msg } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";

import { readReport } from "../../lunora/lib/report";
import { PageLink } from "~/components/pages/page-link";
import { FOCUS_TITLE, FocusFrame } from "~/components/landing/focus-frame";
import { buttonVariants } from "~/components/ui/button-variants";
import { ReportView } from "~/components/report/report-view";
import type { Branding } from "../../lunora/lib/logo";
import type { ReportView as Report } from "../../lunora/lib/report";
import { NOINDEX_NOFOLLOW } from "~/lib/seo";

export const Route = createFileRoute("/shared/$token")({
    component: SharedReport,
    head: ({ match }) => ({ meta: [NOINDEX_NOFOLLOW, { title: match.context.i18n._(msg`Bericht`) }] }),
});

/** A report shared by link, outside the app: no account, no navigation (the frame has only the way to the start page). The link's signature is the whole authorisation. */
const fetchShared = async (token: string): Promise<{ branding: Branding | null; report: Report; siteName: string } | "gone"> => {
    const response = await fetch(`/shared-report/${encodeURIComponent(token)}`, { headers: { "x-share-token": token } });

    if (!response.ok) {
        return "gone";
    }

    const body = (await response.json()) as { branding?: Branding | null; report: string; siteName: string };
    const report = readReport(body.report);

    return report ? { branding: body.branding ?? null, report, siteName: body.siteName } : "gone";
};

function SharedReport() {
    const { token } = Route.useParams();
    const { data: state } = useQuery({ queryFn: () => fetchShared(token), queryKey: ["shared-report", token], retry: false });

    if (state === undefined) {
        // Without the product's name until the report says whether it carries an agency's own branding.
        return (
            <FocusFrame branding="pending" wide>
                <p aria-busy="true">
                    <Trans>Bericht wird geladen …</Trans>
                </p>
            </FocusFrame>
        );
    }

    if (state === "gone") {
        return (
            <FocusFrame labelledBy="gone-h">
                <div className="grid justify-items-start gap-4">
                    <h1 className={FOCUS_TITLE} id="gone-h">
                        <Trans>Dieser Link gilt nicht mehr</Trans>
                    </h1>
                    <p>
                        <Trans>
                            Ein geteilter Bericht ist nur begrenzte Zeit lesbar und endet früher, wenn die Prüfung gelöscht wird. Bitte die Person, die dir
                            den Link geschickt hat, um einen neuen.
                        </Trans>
                    </p>
                    <PageLink className={buttonVariants()} page="check">
                        <Trans>Eigene Website prüfen</Trans>
                    </PageLink>
                </div>
            </FocusFrame>
        );
    }

    return (
        <FocusFrame bare branding={state.branding?.name || state.branding?.logo ? "agency" : "product"}>
            <ReportView branding={state.branding} heading="h1" report={state.report} shotUrl={(id) => `/shared-report/${encodeURIComponent(token)}/shots/${id}`} siteName={state.siteName} />
        </FocusFrame>
    );
}
