import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import { ArrowLeft, Building2, ChartColumn, CreditCard, Handshake, SearchCheck, Users } from "lucide-react";
import type { ReactNode } from "react";

import { authClient } from "../../auth-client";
import { AccountMenu, Brand, CollapseButton, OPEN_ONLY } from "~/components/app/app-sidebar";
import { Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider } from "~/components/ui/sidebar";
import type { AdminTab } from "~/lib/admin";

const AREAS: readonly { icon: LucideIcon; label: MessageDescriptor; tab: AdminTab }[] = [
    { icon: Users, label: msg`Nutzer`, tab: "nutzer" },
    { icon: Building2, label: msg`Organisationen`, tab: "organisationen" },
    { icon: CreditCard, label: msg`Abos`, tab: "abos" },
    { icon: Handshake, label: msg`Partner`, tab: "partner" },
    { icon: SearchCheck, label: msg`Kostenlose Prüfung`, tab: "pruefung" },
    { icon: ChartColumn, label: msg`Kennzahlen`, tab: "kennzahlen" },
];

/**
 * The platform administration's frame: the app's own sidebar with the areas of the platform in it. The app shell itself needs an organisation and an
 * admin may have none, so the way back to the app is there only for someone who has one. Each area brings its page (`AdminPage`).
 */
export const AdminFrame = ({ children, tab = "nutzer" }: { children: ReactNode; tab?: AdminTab }): ReactNode => {
    const { i18n, t } = useLingui();
    const { data: session } = authClient.useSession();
    const { data: organizations } = authClient.useListOrganizations();
    const inApp = (organizations?.length ?? 0) > 0;

    return (
        <SidebarProvider className="lanthari-theme">
            <a
                className="sr-only z-50 rounded-sm bg-surface-inverse px-4 py-3 text-on-surface-inverse focus:not-sr-only focus:fixed focus:top-2 focus:left-4"
                href="#main"
            >
                <Trans>Zum Inhalt springen</Trans>
            </a>
            <Sidebar aria-label={t`Navigation`} collapsible="icon" variant="inset">
                <SidebarHeader className="gap-2 p-3 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-0">
                    <div className="flex items-center justify-between gap-1 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:gap-2">
                        <Brand className={OPEN_ONLY} />
                        <CollapseButton />
                    </div>
                </SidebarHeader>
                <SidebarContent className="px-4 group-data-[collapsible=icon]:px-0">
                    <nav aria-label={t`Hauptnavigation`} className="grid gap-4">
                        {inApp ? (
                            <SidebarMenu className="group-data-[collapsible=icon]:items-center">
                                <SidebarMenuItem>
                                    <SidebarMenuButton render={<Link to="/dashboard" />} tooltip={t`Zurück zur App`}>
                                        <ArrowLeft aria-hidden="true" />
                                        <span>
                                            <Trans>Zurück zur App</Trans>
                                        </span>
                                    </SidebarMenuButton>
                                </SidebarMenuItem>
                            </SidebarMenu>
                        ) : undefined}
                        <SidebarGroup className="p-0">
                            <SidebarGroupLabel className="px-3 font-table-head text-table-head font-semibold tracking-table-head text-muted-foreground uppercase group-data-[collapsible=icon]:pointer-events-none">
                                <Trans>Plattform</Trans>
                            </SidebarGroupLabel>
                            <SidebarMenu className="group-data-[collapsible=icon]:items-center">
                                {AREAS.map((area) => (
                                    <SidebarMenuItem key={area.tab}>
                                        <SidebarMenuButton
                                            isActive={area.tab === tab}
                                            // The first area is the address without a tab.
                                            render={<Link aria-current={area.tab === tab ? "page" : undefined} search={{ tab: area.tab === "nutzer" ? undefined : area.tab }} to="/admin" />}
                                            tooltip={i18n._(area.label)}
                                        >
                                            <area.icon aria-hidden="true" />
                                            <span>{i18n._(area.label)}</span>
                                        </SidebarMenuButton>
                                    </SidebarMenuItem>
                                ))}
                            </SidebarMenu>
                        </SidebarGroup>
                    </nav>
                </SidebarContent>
                {/* The account's menu holds the language, the legal pages and the cookie settings. */}
                <SidebarFooter className="p-3 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-0">
                    <AccountMenu userEmail={session?.user.email} userName={session?.user.name} />
                </SidebarFooter>
            </Sidebar>
            {children}
        </SidebarProvider>
    );
};
