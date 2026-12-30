import { useLingui } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import type { LegalArea } from "../../../lunora/lib/legal-area";
import { statementDraftApplies } from "../../../lunora/lib/legal-area";
import { can } from "../../../lunora/lib/permissions";
import { useMe } from "~/components/app/me-context";
import { PageHead } from "~/components/app/page-head";
import { ScrollRow } from "~/components/app/scroll-row";
import { cn } from "~/lib/utils";

export type SiteTab = "aenderungen" | "barrierefreiheit" | "settings" | "manuell" | "uebersicht";

const TAB_CLASS =
    "-mb-px inline-flex min-h-11 shrink-0 items-center border-b-2 border-transparent text-body-sm font-medium whitespace-nowrap text-muted-foreground data-[selected=true]:border-foreground data-[selected=true]:text-foreground [@media(hover:hover)]:hover:text-foreground";

/**
 * The areas of one website: the overview, the changes, the guided manual tests, the accessibility information and the settings.
 * The open one is marked by the page that renders this. The router adds a mark of its own, so the overview and the settings,
 * which share an address the others begin with, match it exactly: one tab is current, never two. The rule runs the whole width
 * of the page, like the header's above it.
 */
const SiteTabs = ({ current, joined, siteId, statement }: { current: SiteTab; joined: boolean; siteId: string; statement: boolean }): ReactNode => {
    const { t } = useLingui();
    const { orgRole } = useMe();

    return (
        <nav aria-label={t`Bereiche dieser Website`} className={cn("sticky top-0 z-30 col-[1/-1]! -mt-px border-b bg-card", !joined && "mb-8")}>
            <ScrollRow className="gap-6 px-4 md:px-8" current={current}>
                <Link activeOptions={{ exact: true, includeSearch: true }} aria-current={current === "uebersicht" ? "page" : undefined} className={TAB_CLASS} data-selected={current === "uebersicht"} params={{ siteId }} search={{}} to="/sites/$siteId">
                    {t`Übersicht`}
                </Link>
                <Link aria-current={current === "aenderungen" ? "page" : undefined} className={TAB_CLASS} data-selected={current === "aenderungen"} params={{ siteId }} to="/sites/$siteId/changes">
                    {t`Änderungen`}
                </Link>
                <Link aria-current={current === "manuell" ? "page" : undefined} className={TAB_CLASS} data-selected={current === "manuell"} params={{ siteId }} to="/sites/$siteId/manual-testing">
                    {t`Manuelle Prüfung`}
                </Link>
                {statement && can(orgRole, "statement.draft") ? (
                    <Link aria-current={current === "barrierefreiheit" ? "page" : undefined} className={TAB_CLASS} data-selected={current === "barrierefreiheit"} params={{ siteId }} to="/sites/$siteId/accessibility">
                        {t`Barrierefreiheits-Informationen`}
                    </Link>
                ) : undefined}
                <Link
                    activeOptions={{ exact: true, includeSearch: true }}
                    aria-current={current === "settings" ? "page" : undefined}
                    className={TAB_CLASS}
                    data-selected={current === "settings"}
                    params={{ siteId }}
                    search={{ tab: "settings" }}
                    to="/sites/$siteId"
                >
                    {t`Einstellungen`}
                </Link>
            </ScrollRow>
        </nav>
    );
};

/**
 * The header of a website's page: its name and address, the page's action, and the areas of the website as tabs that stay at the
 * top while the page scrolls. The page's content goes inside: a sticky bar cannot leave its own row of the sheet's grid, so the tabs
 * and the content share one wrapper, which has the sheet's columns. `joined` says a second bar follows the tabs directly.
 */
export const SiteHead = ({
    action,
    children,
    current,
    joined = false,
    legalAreaEnabled,
    site,
    siteId,
}: {
    action?: ReactNode;
    children?: ReactNode;
    current: SiteTab;
    joined?: boolean;
    /** Whether the legal area is on (`sites.get`): the accessibility information is for sites under German law only then. */
    legalAreaEnabled: boolean;
    site: { address: string; legalArea?: LegalArea | undefined; name: string };
    siteId: string;
}): ReactNode => (
    <PageHead
        action={action}
        subtitle={site.address}
        tabs={
            <div className="col-[1/-1]! grid grid-cols-subgrid content-start [&>*]:col-start-2">
                <SiteTabs current={current} joined={joined} siteId={siteId} statement={statementDraftApplies(legalAreaEnabled, site)} />
                {children}
            </div>
        }
        title={site.name}
    />
);
