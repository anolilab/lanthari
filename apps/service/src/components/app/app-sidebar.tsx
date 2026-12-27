import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { Briefcase, Check, ChevronsLeft, ChevronsRight, ChevronsUpDown, Globe, ListChecks, LayoutGrid, Plus, Settings, ShieldCheck, Users } from "lucide-react";
import type { ReactNode } from "react";

import { authClient } from "~/auth-client";
import { SERVICE_NAME } from "~/brand";
import { can } from "../../../lunora/lib/permissions";
import { useMe } from "./me-context";
import { useOrgData } from "./org-data";
import { Avatar, AvatarFallback } from "~/components/ui/avatar";
import { Button } from "~/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupLabel,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuBadge,
    SidebarMenuButton,
    SidebarMenuItem,
    useSidebar,
} from "~/components/ui/sidebar";
import { CookieSettingsButton } from "./cookie-settings-button";
import { useLocaleChange } from "./locale-switch";
import { locales } from "~/lib/intl/client";
import { accountLabel, brandLabel } from "~/lib/intl/messages";
import { Lantern } from "./marks";
import { isSettingsPath, SETTINGS_HOME } from "./settings-tabs";
import { isPlatformAdmin } from "~/lib/platform-admin";
import { cn } from "~/lib/utils";

const initials = (name: string | undefined): string =>
    (name ?? "")
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase())
        .join("") || "?";

/** The navigation in groups: the work, the organisation that does it and, for a platform admin, the way to the administration. */
const navFor = (counts: { admin: boolean; clients: boolean; sites: number | undefined; team: number | undefined }) =>
    [
        {
            items: [
                { count: undefined, icon: LayoutGrid, label: msg`Übersicht`, to: "/dashboard" },
                { count: undefined, icon: ListChecks, label: msg`Beobachtungen`, to: "/observations" },
                { count: counts.sites, icon: Globe, label: msg`Websites`, to: "/sites" },
                // Owners and admins: they make clients and put websites under them.
                ...(counts.clients ? [{ count: undefined, icon: Briefcase, label: msg`Kunden`, to: "/clients" }] : []),
            ],
            label: msg`Arbeitsbereich`,
        },
        {
            items: [
                { count: counts.team, icon: Users, label: msg`Team`, to: "/team" },
                { count: undefined, icon: Settings, label: msg`Einstellungen`, to: SETTINGS_HOME },
            ],
            label: msg`Organisation`,
        },
        ...(counts.admin ? [{ items: [{ count: undefined, icon: ShieldCheck, label: msg`Verwaltung`, to: "/admin" }], label: msg`Plattform` }] : []),
    ] as const;

/** A square with an organisation's first letter: the same mark in the switcher and in its menu. */
const OrgTile = ({ className, name }: { className?: string; name: string | undefined }): ReactNode => (
    <span aria-hidden="true" className={cn("grid size-9 shrink-0 place-items-center rounded-md bg-surface-inverse font-display text-lg leading-none text-on-surface-inverse", className)}>
        {(name ?? "?").trim().charAt(0).toUpperCase() || "?"}
    </span>
);

/** The row look shared by the two sidebar menus (organisation on top, account at the bottom): plain on the paper, a tint on hover. */
const SIDEBAR_ROW =
    "h-auto w-full justify-start gap-3 rounded-lg border-transparent bg-transparent px-2 py-2 text-left font-body-sm text-body-sm font-medium normal-case tracking-normal hover:bg-sidebar-accent aria-expanded:bg-sidebar-accent group-data-[collapsible=icon]:size-9 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0";

/** What only the open sidebar shows: names, captions and chevrons. Collapsed, the rail keeps the marks. */
export const OPEN_ONLY = "group-data-[collapsible=icon]:hidden";

/** Folds the sidebar to its rail of icons and back. The rail keeps this button, so the way back never leaves the screen. */
export const CollapseButton = (): ReactNode => {
    const { state, toggleSidebar } = useSidebar();
    const { t } = useLingui();
    const collapsed = state === "collapsed";

    return (
        <Button
            aria-expanded={!collapsed}
            aria-label={collapsed ? t`Navigation ausklappen` : t`Navigation einklappen`}
            className="hidden size-8 shrink-0 rounded-md border-sidebar-border bg-card text-muted-foreground md:inline-flex"
            onClick={toggleSidebar}
            size="icon-sm"
            title={collapsed ? t`Navigation ausklappen` : t`Navigation einklappen`}
            variant="outline"
        >
            {collapsed ? <ChevronsRight aria-hidden="true" /> : <ChevronsLeft aria-hidden="true" />}
        </Button>
    );
};

export const Brand = ({ className }: { className?: string }): ReactNode => {
    const { i18n } = useLingui();

    return (
        <Link aria-label={brandLabel(i18n)} className="inline-flex min-h-11 items-center gap-2 px-1" to="/dashboard">
            <Lantern />
            <span className={cn("font-display text-xl font-semibold tracking-display", className)} translate="no">
                {SERVICE_NAME}
            </span>
        </Link>
    );
};

const OrgSwitcher = ({ organizationName }: { organizationName: string | undefined }): ReactNode => {
    const { plan } = useOrgData();
    const { data: organizations } = authClient.useListOrganizations();
    const { data: active } = authClient.useActiveOrganization();

    // A switch changes every shard the page is subscribed to, so it is a full load, not a transition.
    const switchTo = async (organizationId: string): Promise<void> => {
        await authClient.organization.setActive({ organizationId });
        globalThis.location.reload();
    };

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button className={cn(SIDEBAR_ROW, "border-input bg-card")} title={organizationName} variant="ghost" />}>
                <OrgTile name={organizationName} />
                <span className={cn("grid min-w-0 flex-1", OPEN_ONLY)}>
                    {/* Two lines for a long name; past that it is cut, and the menu below shows it in full. */}
                    <span className="line-clamp-2 font-semibold whitespace-normal break-words">{organizationName ?? "…"}</span>
                    <span className="text-caption text-muted-foreground">
                        <Trans>Plan {plan.name}</Trans>
                    </span>
                </span>
                <ChevronsUpDown aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground", OPEN_ONLY)} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-64">
                <DropdownMenuGroup>
                    <DropdownMenuLabel>
                        <Trans>Organisationen</Trans>
                    </DropdownMenuLabel>
                    {(organizations ?? []).map((organization) => (
                        <DropdownMenuItem
                            aria-current={organization.id === active?.id ? "true" : undefined}
                            className="min-h-11 gap-3"
                            key={organization.id}
                            onClick={() => {
                                void switchTo(organization.id);
                            }}
                        >
                            <OrgTile className="size-7 text-base" name={organization.name} />
                            <span className="min-w-0 flex-1 break-words">{organization.name}</span>
                            {organization.id === active?.id ? <Check aria-hidden="true" className="size-4 shrink-0" /> : undefined}
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="min-h-11 gap-3" render={<Link params={{ view: "organizations" }} to="/auth/$view" />}>
                    <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-md border border-dashed border-edge">
                        <Plus className="size-4" />
                    </span>
                    <Trans>Organisation anlegen oder verwalten</Trans>
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
};

export const AccountMenu = ({ userEmail, userName }: { userEmail: string | undefined; userName: string | undefined }): ReactNode => {
    const navigate = useNavigate();
    const { i18n, t } = useLingui();
    const changeLocale = useLocaleChange();

    const signOut = async (): Promise<void> => {
        await authClient.signOut();
        await navigate({ params: { view: "sign-in" }, to: "/auth/$view" });
    };

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button aria-label={userName ? accountLabel(i18n, userName) : t`Dein Konto`} className={SIDEBAR_ROW} variant="ghost" />
                }
            >
                <Avatar className="size-9">
                    <AvatarFallback className="bg-tint text-xs font-semibold text-link">{initials(userName)}</AvatarFallback>
                </Avatar>
                <span className={cn("grid min-w-0 flex-1", OPEN_ONLY)}>
                    <span className="truncate font-semibold">{userName}</span>
                    {userEmail ? <span className="truncate text-caption font-normal text-muted-foreground">{userEmail}</span> : undefined}
                </span>
                <ChevronsUpDown aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground", OPEN_ONLY)} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-64" side="top">
                <DropdownMenuGroup>
                    {userEmail ? <DropdownMenuLabel className="break-all font-normal text-muted-foreground">{userEmail}</DropdownMenuLabel> : undefined}
                    <DropdownMenuItem className="min-h-11" render={<Link to="/settings/account" />}>
                        <Trans>Konto</Trans>
                    </DropdownMenuItem>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                {/* The language is rarely changed, so it lives here and not in the foot of the sidebar. */}
                <DropdownMenuGroup>
                    <DropdownMenuLabel>
                        <Trans>Sprache</Trans>
                    </DropdownMenuLabel>
                    {Object.entries(locales).map(([locale, name]) => (
                        <DropdownMenuItem
                            aria-current={locale === i18n.locale ? "true" : undefined}
                            className="min-h-11 gap-3"
                            key={locale}
                            lang={locale}
                            onClick={() => {
                                void changeLocale(locale);
                            }}
                        >
                            <span className="min-w-0 flex-1">{name}</span>
                            {locale === i18n.locale ? <Check aria-hidden="true" className="size-4 shrink-0" /> : undefined}
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                    {/* The two legal pages open in a new tab, so the page the member was working on stays as it is. */}
                    <DropdownMenuItem className="min-h-11" render={<Link rel="noopener" target="_blank" to="/legal-notice" />}>
                        <Trans>Impressum</Trans>
                    </DropdownMenuItem>
                    <DropdownMenuItem className="min-h-11" render={<Link rel="noopener" target="_blank" to="/privacy" />}>
                        <Trans>Datenschutz</Trans>
                    </DropdownMenuItem>
                    {/* A button does not stretch to its container like a link does, so the item asks for the full width, or its hover covers only the label. */}
                    <DropdownMenuItem className="min-h-11 w-full text-left" nativeButton render={<CookieSettingsButton />} />
                    <DropdownMenuItem
                        className="min-h-11"
                        onClick={() => {
                            void signOut();
                        }}
                    >
                        <Trans>Abmelden</Trans>
                    </DropdownMenuItem>
                </DropdownMenuGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    );
};

export const AppSidebar = ({
    organizationName,
    userEmail,
    userName,
}: {
    organizationName: string | undefined;
    userEmail: string | undefined;
    userName: string | undefined;
}): ReactNode => {
    const pathname = useRouterState({ select: (state) => state.location.pathname });
    const { ready, seats, sites } = useOrgData();
    const { orgRole } = useMe();
    const { data: session } = authClient.useSession();
    const nav = navFor({ admin: isPlatformAdmin(session?.user), clients: can(orgRole, "clients.manage"), sites: ready ? sites.length : undefined, team: seats });
    const { i18n, t } = useLingui();

    return (
        <Sidebar aria-label={t`Navigation`} collapsible="icon" variant="inset">
            {/* On top: the product, then whose work this is and the way to another organisation. */}
            <SidebarHeader className="gap-2 p-3 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-0">
                <div className="flex items-center justify-between gap-1 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:gap-2">
                    <Brand className={OPEN_ONLY} />
                    <CollapseButton />
                </div>
                <OrgSwitcher organizationName={organizationName} />
            </SidebarHeader>
            <SidebarContent className="px-4 group-data-[collapsible=icon]:px-0">
                <nav aria-label={t`Hauptnavigation`} className="grid gap-4">
                    {nav.map((group) => (
                        <SidebarGroup className="p-0" key={group.label.id}>
                            <SidebarGroupLabel className="px-3 font-table-head text-table-head font-semibold tracking-table-head text-muted-foreground uppercase group-data-[collapsible=icon]:pointer-events-none">{i18n._(group.label)}</SidebarGroupLabel>
                            {/* Centred on the rail, so the icons line up with the organisation mark and the avatar. */}
                            <SidebarMenu className="group-data-[collapsible=icon]:items-center">
                                {group.items.map((item) => (
                                    <SidebarMenuItem key={item.to}>
                                        <SidebarMenuButton
                                            isActive={pathname === item.to || pathname.startsWith(`${item.to}/`) || (item.to === SETTINGS_HOME && isSettingsPath(pathname))}
                                            render={<Link to={item.to} />}
                                            tooltip={i18n._(item.label)}
                                        >
                                            <item.icon aria-hidden="true" />
                                            <span>{i18n._(item.label)}</span>
                                        </SidebarMenuButton>
                                        {item.count === undefined ? undefined : <SidebarMenuBadge className="text-muted-foreground tabular-nums">{item.count}</SidebarMenuBadge>}
                                    </SidebarMenuItem>
                                ))}
                            </SidebarMenu>
                        </SidebarGroup>
                    ))}
                </nav>
            </SidebarContent>
            {/* The account closes the column; its menu holds the language. */}
            <SidebarFooter className="p-3 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-0">
                <AccountMenu userEmail={userEmail} userName={userName} />
            </SidebarFooter>
        </Sidebar>
    );
};
