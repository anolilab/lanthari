import { Trans } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { SidebarInset, SidebarProvider, SidebarTrigger } from "~/components/ui/sidebar";
import { ActivityAside, ActivityProvider, ActivityToggle } from "./activity-panel";
import { AppSidebar, Brand } from "./app-sidebar";
import { TrialBanner } from "./trial-banner";

/**
 * The signed-in frame, three panes from 80rem: the sidebar, the page as a white sheet, and the activity column on the same
 * paper as the sidebar (`activity-panel.tsx`). Below 768px the sidebar is an off-canvas sheet opened from a slim top bar,
 * and below 80rem the activity panel is a sheet from the right. The content column answers to its own width (container
 * queries), not the window's.
 */
export const AppShell = ({
    children,
    organizationName,
    userEmail,
    userName,
}: {
    children: ReactNode;
    organizationName: string | undefined;
    userEmail: string | undefined;
    userName: string | undefined;
}): ReactNode => (
    <SidebarProvider className="lanthari-theme">
        <ActivityProvider>
        <a
            className="sr-only z-50 rounded-sm bg-surface-inverse px-4 py-3 text-on-surface-inverse focus:not-sr-only focus:fixed focus:top-2 focus:left-4"
            href="#main"
        >
            <Trans>Zum Inhalt springen</Trans>
        </a>
        <AppSidebar organizationName={organizationName} userEmail={userEmail} userName={userName} />
        {/* The work sits on one white sheet; from md it is inset into the paper the sidebar sits on, flat and ruled, no shadow. */}
        <SidebarInset className="bg-card md:peer-data-[variant=inset]:rounded-lg md:peer-data-[variant=inset]:border md:peer-data-[variant=inset]:shadow-none">
            <header className="flex h-14 items-center gap-2 border-b bg-sidebar px-3 md:hidden">
                <SidebarTrigger className="size-11" />
                <Brand />
                <div className="ml-auto">
                    <ActivityToggle compact />
                </div>
            </header>
            <TrialBanner />
            {/* A full-bleed grid: everything sits in the padded middle column, as wide as the sheet, so tables and lists line up with
                the header's action; the page header spans the sheet edge to edge. Running text caps its own line length. */}
            <main
                className="@container grid w-full grid-cols-[1rem_minmax(0,1fr)_1rem] content-start pb-16 outline-none md:grid-cols-[2rem_minmax(0,1fr)_2rem] [&>*]:col-start-2"
                id="main"
                tabIndex={-1}
            >
                {children}
            </main>
        </SidebarInset>
        <ActivityAside />
        </ActivityProvider>
    </SidebarProvider>
);
