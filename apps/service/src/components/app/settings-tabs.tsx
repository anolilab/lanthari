import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { Link, useLocation } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { useSiteFlags } from "~/hooks/use-site-flags";
import type { SiteFlags } from "~/lib/site-flags";
import { can } from "../../../lunora/lib/permissions";
import { useMe } from "./me-context";
import { PageHead } from "./page-head";
import { ScrollRow } from "./scroll-row";

type SettingsPath = "/settings/billing" | "/settings/data" | "/settings/notifications" | "/settings/referrals" | "/settings/report" | "/settings/tokens";

/** The pages of the organisation's settings, in tab order; a page only some roles may use is left out for the others, and the referrals while there is no paid plan to earn from or the programme is off (`REFERRALS_ENABLED`). */
const PAGES: ReadonlyArray<{ allowed: (role: string | undefined, flags: SiteFlags) => boolean; label: MessageDescriptor; to: SettingsPath }> = [
    { allowed: () => true, label: msg`Abrechnung`, to: "/settings/billing" },
    { allowed: (role: string | undefined) => can(role, "report.branding"), label: msg`Bericht`, to: "/settings/report" },
    { allowed: (role: string | undefined) => can(role, "alerts.manage"), label: msg`Benachrichtigungen`, to: "/settings/notifications" },
    { allowed: (role, { paidPlansOnSale, referralsEnabled }) => paidPlansOnSale && referralsEnabled && can(role, "referrals.read"), label: msg`Empfehlen`, to: "/settings/referrals" },
    { allowed: (role: string | undefined) => can(role, "data.export"), label: msg`Daten`, to: "/settings/data" },
    // Only for those who may make tokens: everyone else would land on a page that only says no.
    { allowed: (role: string | undefined) => can(role, "mcp.tokens"), label: msg`Programme`, to: "/settings/tokens" },
];

/** Where the sidebar's one settings entry leads: the page every role may open. */
export const SETTINGS_HOME: SettingsPath = "/settings/billing";

/** Whether the address is one of the settings pages; the account page is the person's, not the organisation's. */
export const isSettingsPath = (pathname: string): boolean => PAGES.some((page) => pathname === page.to || pathname.startsWith(`${page.to}/`));

/** The tabs under a settings page's header. */
export const SettingsTabs = (): ReactNode => {
    const { i18n, t } = useLingui();
    const { orgRole } = useMe();
    const flags = useSiteFlags();
    const pathname = useLocation({ select: (location) => location.pathname });

    return (
        <nav aria-label={t`Einstellungen`} className="col-[1/-1]! -mt-px mb-8 border-b">
            <ScrollRow className="gap-6 px-4 md:px-8" current={pathname}>
                {PAGES.filter((page) => page.allowed(orgRole, flags)).map((page) => (
                    <Link
                        className="data-[status=active]:border-foreground data-[status=active]:text-foreground text-body-sm text-muted-foreground [@media(hover:hover)]:hover:text-foreground -mb-px inline-flex min-h-11 items-center border-b-2 border-transparent font-medium whitespace-nowrap"
                        key={page.to}
                        to={page.to}
                    >
                        {i18n._(page.label)}
                    </Link>
                ))}
            </ScrollRow>
        </nav>
    );
};

/** A settings page's header: one title for all of them, the page's own line of context, the settings tabs under it. */
export const SettingsHead = ({ action, subtitle }: { action?: ReactNode; subtitle?: ReactNode }): ReactNode => {
    const { t } = useLingui();

    return <PageHead action={action} subtitle={subtitle} tabs={<SettingsTabs />} title={t`Einstellungen`} />;
};
