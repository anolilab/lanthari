import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import { ActivityToggle } from "./activity-panel";

/**
 * The page's header bar: title and one line of context on the left, the page's action on the right, a hairline under it.
 * It spans the whole sheet (the shell's `main` is a full-bleed grid); the content below keeps the padded column. A page of
 * several tabs passes them as `tabs`: they sit under the bar, which then leaves the gap below to them.
 */
export const PageHead = ({ action, subtitle, tabs, title }: { action?: ReactNode; subtitle?: ReactNode; tabs?: ReactNode; title: string }): ReactNode => (
    <>
        {/* One height on every page (title, context line and action, or less), so the rule under it never moves between pages. */}
        <header className={cn("col-[1/-1]! flex min-h-[6.75rem] flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b px-4 py-5 md:px-8", tabs === undefined && "mb-8")}>
            {/* In a wide column a long line of context wraps instead of pushing the buttons under the title. */}
            <div className="min-w-0 @min-[40rem]:flex-1 @min-[40rem]:basis-80">
                <h1 className="font-display text-[1.75rem] leading-[1.15] font-medium tracking-display text-balance">{title}</h1>
                {subtitle ? <p className="mt-1 text-body-sm text-muted-foreground">{subtitle}</p> : undefined}
            </div>
            <div className="flex flex-wrap items-center gap-3">
                {action}
                <ActivityToggle />
            </div>
        </header>
        {tabs}
    </>
);
