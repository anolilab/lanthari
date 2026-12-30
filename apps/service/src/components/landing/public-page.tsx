import type { ReactNode } from "react";

import { cn } from "~/lib/utils";

import { PublicFrame } from "./public-frame";
import { HEADLINE, PAD, PageSheet } from "./page-sheet";

/** The frame of a public page outside the landing page: the shared header and footer around one sheet with a title. */
export const PublicPage = ({ children, intro, title }: { children: ReactNode; intro: string; title: string }): ReactNode => (
    <PublicFrame>
        <PageSheet className={cn(PAD, "grid gap-8 py-12 min-[900px]:py-14")}>
            <header className="grid gap-2">
                <h1 className={HEADLINE}>{title}</h1>
                <p className="text-muted-foreground">{intro}</p>
            </header>
            {children}
        </PageSheet>
    </PublicFrame>
);
